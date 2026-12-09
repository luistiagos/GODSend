#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Cliente de leitura dos CHAMADOS DE SUPORTE e das conversas de WhatsApp.

Implementa os Passos 1-3 e a medicao do Passo 4c da skill `triagem-chamados`.
NAO classifica nada: ler os logs, agrupar por causa, confirmar no codigo-fonte e
escrever os bug docs e trabalho do agente.

USO
    python chamado.py abertos                 # chamados aberto/em_atendimento
    python chamado.py ticket 29 46            # ficha + linha do tempo de cada chamado
    python chamado.py conversa 29             # conversa inteira -> arquivo UTF-8
    python chamado.py conversa-lid 108649888370692@lid
    python chamado.py promessas 29            # promessa de humano x chegada do humano
    python chamado.py sql "SELECT ..."        # valvula de escape (so SELECT)
    python chamado.py memoria 560             # triagem anterior, pendencia, problemas, telemetria
    python chamado.py problemas               # problemas abertos (id, classe, titulo)
    python chamado.py gravar-triagem t.json   # ENSAIA o lote da triagem (nada grava)
    python chamado.py gravar-triagem t.json --executar   # grava

SAIDA: <pasta do script>/saida-chamados/  (ou $TRIAGEM_CHAMADOS_OUT)

TOKEN: `DIAG_API_TOKEN`, pelo leitor do retrobatnew (`source/scripts/env_local.py`): variavel
de ambiente nao vazia ou a linha do `source/.env`. NUNCA e impresso nem gravado em disco.
`memoria` e `gravar-triagem` usam outro segredo, `SUPPORT_MEMORY_TOKEN`, lido do mesmo jeito.

ENTRADA DO gravar-triagem (JSON, UTF-8):
    {"chamado": 560,
     "registro": "<caminho do registro do Passo 7.9>",
     "veredito": "1 achado: bug novo no DSG; 0 descartados",
     "texto": "opcional: o resto do resumo",
     "bugs": [{"projeto": "digitalstoregamesproject", "doc": "<caminho do bug doc>",
               "titulo": "...", "classe": "bug"}],
     "ligar": [12],
     "pendencia": "o que falta" | null}
  `pendencia` e obrigatoria: texto grava a pendencia; null conclui a vigente (nada falta).
O leitor e achado subindo do script e do diretorio atual; fora do retrobatnew e dos repos
irmaos dele, defina RETROBAT_ROOT.
"""
import datetime
import io
import json
import os
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path

BASE = "https://digitalstoregames.pythonanywhere.com"
# A saida fica AO LADO do proprio script: copie o script para o scratchpad da SESSAO e os
# artefatos ficam la tambem. Nao use pasta compartilhada (ex.: o Temp do Windows): outra
# sessao sobrescreve o arquivo por um script de CLI diferente, e o seu comando vira saida
# vazia com exit 0 -- que parece sucesso.
OUT = os.environ.get("TRIAGEM_CHAMADOS_OUT") or os.path.join(
    os.path.dirname(os.path.abspath(__file__)), "saida-chamados")

TABELA_TICKET = "wpp_support_ticket"
TABELA_EVENTO = "wpp_support_ticket_event"
TABELA_MSG = "Wpp_proccess"

# Prefixos de msg_id que o webhook grava como NOTA INTERNA: nunca foram enviadas ao
# cliente, e o proprio webhook as pula ao remontar o historico do agente.
INTERNOS = ("internal_consult_", "silent_handoff_")


def _achar_env_local():
    """O scripts/env_local.py do retrobatnew (leitor das chaves e do mapa da maquina), ou None. O normal e rodar uma
    COPIA deste script (scratchpad, outro repo, ~/.claude/skills), entao nao ha caminho fixo: RETROBAT_ROOT ->
    ancestrais deste arquivo e do cwd, olhando <a>/scripts, <a>/source/scripts e <a>/retrobatnew/source/scripts
    (AGENTS.md do retrobatnew, regra 5). O cwd da sessao e o repo onde ela abriu."""
    candidatos = []
    raiz = os.environ.get("RETROBAT_ROOT", "").strip()
    if raiz:
        candidatos.append(Path(raiz) / "source" / "scripts")
    for inicio in (Path(__file__).resolve().parent, Path.cwd().resolve()):
        for a in (inicio, *inicio.parents):
            candidatos += [a / "scripts", a / "source" / "scripts", a / "retrobatnew" / "source" / "scripts"]
    for pasta in candidatos:
        if (pasta / "env_local.py").is_file() and (pasta / "raiz_projeto.py").is_file():
            if str(pasta) not in sys.path:
                sys.path.insert(0, str(pasta))
            import env_local
            return env_local
    return None


def _env_local():
    env_local = _achar_env_local()
    if env_local is None:
        raise SystemExit("leitor de chaves do retrobatnew (source/scripts/env_local.py) nao encontrado subindo deste "
                         "script nem do diretorio atual: defina RETROBAT_ROOT com a raiz do retrobatnew")
    return env_local


def _token():
    return _env_local().obter("DIAG_API_TOKEN")


def q(sql, limit=500):
    """Roda um SELECT no /diag/query. Aborta com a mensagem do servidor em caso de erro."""
    corpo = json.dumps({"sql": sql, "limit": limit}).encode("utf-8")
    req = urllib.request.Request(
        BASE + "/diag/query",
        data=corpo,
        headers={
            "Authorization": "Bearer " + _token(),
            "Content-Type": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            dados = json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        if e.code != 401:
            raise
        # uma variavel antiga no ambiente vence o .env e faz a chave nova parecer invalida
        raise SystemExit("o /diag/query recusou o DIAG_API_TOKEN (401); a chave veio de: "
                         + str(_env_local().origem("DIAG_API_TOKEN")))
    if "rows" not in dados:
        raise SystemExit("erro do /diag/query: " + json.dumps(dados, ensure_ascii=False))
    return dados["rows"]


def _esc(v):
    return str(v).replace("\\", "\\\\").replace("'", "''")


def _saida(nome):
    if not os.path.isdir(OUT):
        os.makedirs(OUT)
    return os.path.join(OUT, nome)


def _dump(nome, obj):
    caminho = _saida(nome)
    with io.open(caminho, "w", encoding="utf-8") as f:
        f.write(json.dumps(obj, indent=2, ensure_ascii=False, default=str))
    return caminho


def _dt(v):
    return datetime.datetime.fromisoformat(str(v).replace(" ", "T")[:19])


# --------------------------------------------------------------------------- aliases
def _variantes_telefone(digitos):
    """Variantes BR do telefone (com e sem o 9o digito).

    Mesma ideia de `wppdao._br_phone_variants`; aqui so o que o LIKE precisa."""
    d = re.sub(r"\D", "", digitos or "")
    if not d:
        return []
    out = set([d])
    if d.startswith("55") and len(d) >= 12:
        ddd, resto = d[2:4], d[4:]
        if len(resto) == 8:
            out.add("55" + ddd + "9" + resto)
        elif len(resto) == 9 and resto.startswith("9"):
            out.add("55" + ddd + resto[1:])
    return sorted(out)


def _where_conversa(lid, telefone):
    """WHERE que casa a conversa por lid OU por qualquer variante do telefone.

    O join e por PREFIXO porque as colunas guardam o JID inteiro
    (`<numero>@s.whatsapp.net`, `<id>@lid`) e o phone-jid as vezes vem truncado."""
    chaves = []
    if lid:
        chaves.append(str(lid).split("@")[0])
    for v in _variantes_telefone(telefone):
        chaves.append(v)
    if not chaves:
        raise SystemExit("sem lid nem telefone para montar o filtro")
    partes = []
    for k in sorted(set(chaves)):
        k = _esc(k)
        partes.append("main_phone LIKE '" + k + "%'")
        partes.append("alt_phone  LIKE '" + k + "%'")
    return "(" + " OR ".join(partes) + ")"


# -------------------------------------------------------------------------- comandos
def cmd_abertos():
    linhas = q(
        "SELECT id, lid, telefone, email, status, aberto_em, origem_agente, "
        "ultima_msg_cliente_em, ultima_msg_operador_em, LEFT(msg_abertura, 90) AS abertura "
        "FROM `" + TABELA_TICKET + "` WHERE status <> 'fechado' ORDER BY aberto_em DESC"
    )
    for r in linhas:
        print("#%-5s %-14s %-16s %s" % (r["id"], r["status"], r.get("telefone"), r["aberto_em"]))
        print("      agente=%s  lid=%s" % (r.get("origem_agente"), r.get("lid")))
        print("      ult.cliente=%s  ult.operador=%s"
              % (r.get("ultima_msg_cliente_em"), r.get("ultima_msg_operador_em")))
        print("      %s" % (r.get("abertura") or "").replace("\n", " "))
    print("")
    print("%d chamado(s) nao fechado(s) -> %s" % (len(linhas), _dump("abertos.json", linhas)))


def cmd_ticket(ids):
    lista = ",".join(str(int(i)) for i in ids)
    fichas = q("SELECT * FROM `" + TABELA_TICKET + "` WHERE id IN (" + lista + ") ORDER BY id")
    if not fichas:
        raise SystemExit("nenhum chamado com id em (" + lista + ")")
    eventos = q("SELECT * FROM `" + TABELA_EVENTO + "` WHERE ticket_id IN (" + lista
                + ") ORDER BY ticket_id, id")
    campos = ("lid", "telefone", "email", "aberto_em", "fechado_em", "fechado_por",
              "origem_agente", "origem_motivo", "pacote_json", "compras_status",
              "acesso_entregue", "reembolso", "reembolso_motivo", "resumo_status",
              "resumo_problema", "resumo_onde", "ultima_msg_cliente_em",
              "ultima_msg_operador_em")
    for t in fichas:
        print("=" * 78)
        print("CHAMADO #%s  status=%s (%s)" % (t["id"], t["status"], t.get("status_em")))
        for k in campos:
            if t.get(k) not in (None, ""):
                print("  %-24s %s" % (k, t[k]))
        print("  msg_abertura: %s" % (t.get("msg_abertura") or "").replace("\n", " ")[:300])
        print("  -- linha do tempo --")
        for e in [e for e in eventos if e["ticket_id"] == t["id"]]:
            print("  %s  %-18s %s -> %s  (%s) por %s"
                  % (e["criado_em"], e["tipo"], e.get("de"), e.get("para"),
                     e.get("motivo") or "-", e.get("autor")))
    print("")
    print("-> %s" % _dump("tickets.json", {"tickets": fichas, "eventos": eventos}))


def _baixar_conversa(lid, telefone, rotulo):
    where = _where_conversa(lid, telefone)
    linhas, ultimo = [], 0
    while True:
        lote = q(
            "SELECT id, msg_id, main_phone, alt_phone, role, dttime, message FROM `"
            + TABELA_MSG + "` WHERE " + where + " AND id > " + str(ultimo)
            + " ORDER BY id ASC",
            limit=500,
        )
        linhas.extend(lote)
        if len(lote) < 500:
            break
        ultimo = lote[-1]["id"]
    caminho = _saida("conversa_" + rotulo + ".txt")
    with io.open(caminho, "w", encoding="utf-8") as f:
        f.write("# conversa %s (lid=%s telefone=%s) - %d mensagens\n"
                % (rotulo, lid, telefone, len(linhas)))
        f.write("# role: customer=cliente | user=OPERADOR HUMANO | resto=agente/bot\n")
        f.write("# [INTERNA] = msg_id interno, NUNCA foi enviada ao cliente\n\n")
        for r in linhas:
            interna = " [INTERNA]" if str(r.get("msg_id") or "").startswith(INTERNOS) else ""
            f.write("--- [%s] %s %s%s\n%s\n"
                    % (r["id"], r["dttime"], r["role"], interna, r["message"]))
    print("%d mensagens -> %s" % (len(linhas), caminho))
    return linhas


def cmd_conversa(ticket_id):
    t = q("SELECT id, lid, telefone FROM `" + TABELA_TICKET + "` WHERE id = "
          + str(int(ticket_id)))
    if not t:
        raise SystemExit("chamado #%s nao existe" % ticket_id)
    t = t[0]
    return _baixar_conversa(t.get("lid"), t.get("telefone"), "chamado%s" % t["id"])


def cmd_conversa_lid(lid):
    return _baixar_conversa(lid, None, re.sub(r"\W+", "_", str(lid)))


# Promessa de atendimento humano, por FAMILIA de frase, nao por frase literal: o agente varia a
# redacao e a lista literal (a 1a linha) pegava so 38% das promessas de 60 dias de producao.
# Remedir antes de mexer: bug docs/bugs/*/skill-triagem-chamados-promessas-reconhece-so-38pct-*.
# "aciono o suporte" (presente) fica de fora de proposito: quase sempre e oferta condicional.
_EQUIPE = r"(suporte|equipe|nosso time|time t[e\u00e9]cnico|atendente|atendimento humano)"
_PROMESSA = re.compile(
    r"chamando o suporte|acionando o suporte|chamar o suporte|acionar o suporte"
    r"|refor\w+ com o suporte|refor\w+ seu caso|atendente j[a\u00e1] (vai|te)"
    r"|encaminhar o seu caso|deixei seu caso com o suporte|direcionando para o atendente"
    r"|(acionei|acionando|acionad[oa]s?|chamei|chamando) (o |a |nossa |nosso )?" + _EQUIPE
    + r"|(passei|repassei|encaminh[a-z]*|registr[a-z]*|deixei|direcion[a-z]*) .{0,50}" + _EQUIPE
    + r"|(est[a\u00e1]|ficou|segue) com (a |o )?(nossa |nosso )?(suporte|equipe|time)"
    + r"|" + _EQUIPE + r" .{0,40}(assum|retorn|te respond|v[a\u00e3]o te respond|vai te respond"
    r"|seguem? com voc|continua[rm]? com|est[a\u00e1] acompanhando|est[a\u00e1] cuidando"
    r"|cuidar[a\u00e1]? d|est[a\u00e1] verificando)"
    r"|(verificar|vendo isso|confirmar[a-z ]{0,12}) com a equipe",
    re.I,
)


def cmd_promessas(ticket_id):
    linhas = cmd_conversa(ticket_id)
    humanos = [r for r in linhas if r["role"] == "user"]
    prom = [r for r in linhas
            if r["role"] not in ("customer", "user")
            and not str(r.get("msg_id") or "").startswith(INTERNOS)
            and _PROMESSA.search(r["message"] or "")]
    print("")
    print("total=%d  humano(role=user)=%d  promessas de suporte=%d"
          % (len(linhas), len(humanos), len(prom)))
    print("")
    for p in prom:
        seg = [h for h in humanos if _dt(h["dttime"]) > _dt(p["dttime"])]
        if seg:
            h = (_dt(seg[0]["dttime"]) - _dt(p["dttime"])).total_seconds() / 3600.0
            print("  [%s] %s %-18s -> humano em %6.1f h (id %s)"
                  % (p["id"], p["dttime"], p["role"], h, seg[0]["id"]))
        else:
            print("  [%s] %s %-18s -> NENHUM humano depois disso"
                  % (p["id"], p["dttime"], p["role"]))


def cmd_sql(sql):
    if not sql.strip().upper().startswith("SELECT"):
        raise SystemExit("so SELECT (o /diag/query recusa o resto de qualquer jeito)")
    linhas = q(sql)
    print("%d linha(s) -> %s" % (len(linhas), _dump("sql.json", linhas)))


# ------------------------------------------------- memoria do chamado (rota das skills)
# Contrato: porta 3 do design em digitalstoregamesproject,
# docs/modules/chatbot-whatsapp/changes/2026-12-07-problema-conhecido-e-historico-do-chamado/
SEGREDO_MEMORIA = "SUPPORT_MEMORY_TOKEN"
SKILL = "triagem-chamados"
TABELA_PROBLEMA = "wpp_support_issue"
LIMITE_NOTA = 4000  # o mesmo de support_issue.LIMITE_NOTA; aqui so para dizer o tamanho antes
PROJETO_REGISTRO = "retrobatnew"
PASTA_REGISTROS = "docs/triagem/registros/"


def _memoria_http(metodo, caminho, corpo=None):
    """Chama a rota das skills com o SUPPORT_MEMORY_TOKEN. Devolve (status, json). 401 sai com a
    ORIGEM da chave, nunca o valor."""
    dados = json.dumps(corpo).encode("utf-8") if corpo is not None else None
    req = urllib.request.Request(
        BASE + caminho, data=dados, method=metodo,
        headers={"Authorization": "Bearer " + _env_local().obter(SEGREDO_MEMORIA),
                 "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return r.status, json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        if e.code == 401:
            raise SystemExit("a rota das skills recusou o %s (401); a chave veio de: %s"
                             % (SEGREDO_MEMORIA, _env_local().origem(SEGREDO_MEMORIA)))
        if e.code == 503:
            raise SystemExit("a rota das skills esta desligada (503): %s nao esta no servidor"
                             % SEGREDO_MEMORIA)
        try:
            return e.code, json.loads(e.read().decode("utf-8"))
        except ValueError:
            return e.code, {"erro": "HTTP %s sem corpo JSON" % e.code}


def _primeira_linha(texto):
    return (texto or "").strip().split("\n", 1)[0]


def _quando(v):
    """Data da rota (o Flask serializa datetime como RFC 1123, `Wed, 09 Dec 2026 13:38:56 GMT`;
    o dump do teste e ISO) como datetime ingenuo em UTC. Ordenar a string erraria: `Thu` < `Wed`."""
    import email.utils
    s = str(v or "").strip()
    if not s:
        return datetime.datetime.min
    try:
        return email.utils.parsedate_to_datetime(s).replace(tzinfo=None)
    except (TypeError, ValueError):
        return _dt(s)


def triagem_anterior(memoria):
    """A nota `triagem` mais nova do chamado ou dos anteriores da mesma pessoa, com o chamado dela;
    None se nunca houve triagem (EARS-35)."""
    notas = []
    for ch in [memoria] + list(memoria.get("anteriores") or []):
        tid = (ch.get("chamado") or {}).get("id") if ch is memoria else ch.get("id")
        for n in ch.get("notas") or []:
            if n.get("tipo") == "triagem":
                notas.append(dict(n, ticket_id=n.get("ticket_id") or tid))
    if not notas:
        return None
    return max(notas, key=lambda n: (_quando(n.get("criado_em")), n.get("id") or 0))


def cmd_memoria(ticket_id):
    ticket_id = int(ticket_id)
    status, m = _memoria_http("GET", "/diag/support-memory/%d" % ticket_id)
    if status == 404:
        raise SystemExit("chamado #%s nao existe" % ticket_id)
    if status != 200:
        raise SystemExit("a rota da memoria respondeu %s: %s" % (status, json.dumps(m, ensure_ascii=False)))
    ch = m.get("chamado") or {}
    print("CHAMADO #%s  status=%s  aberto_em=%s" % (ch.get("id"), ch.get("status"), ch.get("aberto_em")))
    t = triagem_anterior(m)
    if t is None:
        print("TRIAGEM ANTERIOR: nenhuma")
    else:
        print("TRIAGEM ANTERIOR: %s (chamado #%s, por %s)" % (t.get("criado_em"), t.get("ticket_id"), t.get("autor")))
        print("  %s" % _primeira_linha(t.get("texto")))
        print("  registro: %s" % (t.get("ref") or "-"))
    p = m.get("pendencia")
    print("PENDENCIA: %s" % ("nenhuma" if not p else "%s (%s, %s)" % (p.get("texto"), p.get("autor"), p.get("criado_em"))))
    probs = m.get("problemas") or []
    print("PROBLEMAS LIGADOS: %d" % len(probs))
    for pr in probs:
        print("  #%s [%s/%s] %s  %s" % (pr.get("id"), pr.get("classe"), pr.get("estado"),
                                       pr.get("prioridade"), pr.get("titulo")))
        o = pr.get("orientacao")
        if o:
            print("      orientacao: %s" % _primeira_linha(o.get("texto")))
    ant = m.get("anteriores") or []
    print("CHAMADOS ANTERIORES: %d%s" % (len(ant), " (truncado)" if m.get("anteriores_truncado") else ""))
    for a in ant:
        print("  #%s %s %s  notas=%d problemas=%d" % (a.get("id"), a.get("status"), a.get("aberto_em"),
                                                      len(a.get("notas") or []), len(a.get("problemas") or [])))
    tel = m.get("telemetria") or {}
    print("TELEMETRIA: %s  conta=%s  itens=%d" % (tel.get("status"), tel.get("conta"), len(tel.get("itens") or [])))
    print("")
    print("-> %s" % _dump("memoria_%d.json" % ticket_id, m))
    return m


def cmd_problemas():
    linhas = q("SELECT id, classe, estado, titulo FROM `" + TABELA_PROBLEMA
               + "` WHERE estado = 'aberto' ORDER BY id DESC")
    for r in linhas:
        print("#%-5s %-8s %s" % (r["id"], r["classe"], r["titulo"]))
    print("")
    print("%d problema(s) aberto(s) -> %s" % (len(linhas), _dump("problemas.json", linhas)))
    print("(prioridade: `memoria <chamado>` ou a tela de problemas; o /diag/query nao a calcula)")


def relativo_ao_topo(caminho):
    """O caminho do arquivo relativo ao topo do repositorio git dele (porta 2b), com `/`. Nunca
    digitado: no retrobatnew o topo e `source`, e `source/docs/...` daria outra chave."""
    p = Path(caminho).resolve()
    if not p.is_file():
        raise SystemExit("arquivo nao encontrado: %s" % caminho)
    import subprocess
    r = subprocess.run(["git", "-C", str(p.parent), "rev-parse", "--show-toplevel"],
                       capture_output=True, text=True)
    if r.returncode != 0:
        raise SystemExit("%s nao esta num repositorio git: %s" % (caminho, r.stderr.strip()))
    return p.relative_to(Path(r.stdout.strip()).resolve()).as_posix()


def montar_lote(entrada):
    """As ops da porta 3 a partir da entrada do `gravar-triagem` (EARS-36). Sai com SystemExit
    no que da para recusar antes da rota; o resto (vocabulario, projeto) o backend valida."""
    for chave in ("chamado", "registro", "veredito", "pendencia"):
        if chave not in entrada:
            raise SystemExit("entrada sem `%s` (pendencia: texto, ou null quando nada falta)" % chave)
    chamado = int(entrada["chamado"])
    rel = relativo_ao_topo(entrada["registro"])
    if not rel.startswith(PASTA_REGISTROS):
        raise SystemExit("o registro tem de estar em %s do retrobatnew; veio %s" % (PASTA_REGISTROS, rel))
    ref = PROJETO_REGISTRO + ":" + rel
    veredito = _primeira_linha(entrada["veredito"])
    if not veredito:
        raise SystemExit("veredito vazio")
    texto = "Veredito: " + veredito
    if (entrada.get("texto") or "").strip():
        texto += "\n" + entrada["texto"].strip()
    if len(texto) > LIMITE_NOTA:
        raise SystemExit("nota de triagem com %d caracteres (limite %d): resuma, o registro guarda o resto"
                         % (len(texto), LIMITE_NOTA))
    ops = [{"op": "nota", "ticket_id": chamado, "tipo": "triagem", "texto": texto, "ref": ref}]
    for b in entrada.get("bugs") or []:
        ops.append({"op": "problema_do_bug", "projeto": b.get("projeto"), "bug": relativo_ao_topo(b["doc"]),
                    "titulo": b.get("titulo"), "classe": b.get("classe") or "bug", "chamado": chamado})
    for issue_id in entrada.get("ligar") or []:
        ops.append({"op": "ligar", "issue_id": int(issue_id), "ticket_id": chamado})
    pend = entrada["pendencia"]
    if pend is None or not str(pend).strip():
        ops.append({"op": "concluir_pendencia", "ticket_id": chamado})
    else:
        ops.append({"op": "pendencia", "ticket_id": chamado, "texto": str(pend).strip(), "ref": ref})
    return ops


def cmd_gravar_triagem(arquivo, executar=False):
    with io.open(arquivo, encoding="utf-8") as f:
        entrada = json.load(f)
    ops = montar_lote(entrada)
    corpo = {"skill": SKILL, "dry_run": not executar, "ops": ops}
    status, r = _memoria_http("POST", "/diag/support-memory/apply", corpo)
    print("%s de %d op(s) no chamado #%s -> HTTP %s"
          % ("EXECUCAO" if executar else "ENSAIO (nada gravado; --executar grava)", len(ops), ops[0]["ticket_id"], status))
    if status != 200:
        print(json.dumps(r, indent=2, ensure_ascii=False))
        _dump("gravar-triagem.json", {"corpo": corpo, "status": status, "resposta": r})
        raise SystemExit(1)
    for res in r.get("results") or []:
        op = ops[res["i"]] if isinstance(res.get("i"), int) and res["i"] < len(ops) else {}
        alvo = op.get("bug") or op.get("issue_id") or op.get("tipo") or ""
        acao = res.get("fez") or res.get("faria") or res.get("erro")
        extra = " problema #%s" % res["id"] if op.get("op") == "problema_do_bug" and res.get("id") else ""
        print("  [%s] %-18s %-8s %s%s" % (res.get("i"), res.get("op"), acao, alvo, extra))
    print("")
    print("-> %s" % _dump("gravar-triagem.json", {"corpo": corpo, "status": status, "resposta": r}))
    return corpo, r


def main():
    # O console do Windows e cp1252: sem isto, qualquer acento ou emoji vindo do banco
    # derruba o script com UnicodeEncodeError no meio da impressao.
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    if len(sys.argv) < 2:
        print(__doc__)
        return 2
    cmd, args = sys.argv[1], sys.argv[2:]
    if cmd == "abertos":
        cmd_abertos()
    elif cmd == "ticket":
        cmd_ticket(args)
    elif cmd == "conversa":
        cmd_conversa(args[0])
    elif cmd == "conversa-lid":
        cmd_conversa_lid(args[0])
    elif cmd == "promessas":
        cmd_promessas(args[0])
    elif cmd == "sql":
        cmd_sql(args[0])
    elif cmd == "memoria":
        cmd_memoria(args[0])
    elif cmd == "problemas":
        cmd_problemas()
    elif cmd == "gravar-triagem":
        cmd_gravar_triagem(args[0], executar="--executar" in args[1:])
    else:
        print(__doc__)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
