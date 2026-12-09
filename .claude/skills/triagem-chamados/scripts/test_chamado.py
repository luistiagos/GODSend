# -*- coding: utf-8 -*-
"""Testes do `chamado.py` da skill triagem-chamados (T8 da change
2026-12-07-problema-conhecido-e-historico-do-chamado, no digitalstoregamesproject).

Nada vai a rede: `urllib.request.urlopen` e o leitor de chaves sao trocados por dubles.
Rodar: python -m pytest <pasta>/test_chamado.py -q
"""
import io
import json
import os
import subprocess
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import chamado  # noqa: E402

SEGREDO = "segredo-de-teste-3f9a1c"


class _EnvFalso(object):
    def obter(self, nome):
        assert nome == "SUPPORT_MEMORY_TOKEN"
        return SEGREDO

    def origem(self, nome):
        return ".env"


class _Resposta(object):
    def __init__(self, corpo, status=200):
        self.status = status
        self._b = json.dumps(corpo).encode("utf-8")

    def read(self):
        return self._b

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


@pytest.fixture
def rede(monkeypatch, tmp_path):
    """Grava cada pedido (url, metodo, headers, corpo) e devolve a resposta da fila."""
    pedidos, respostas = [], []

    def urlopen(req, timeout=None):
        corpo = json.loads(req.data.decode("utf-8")) if req.data else None
        pedidos.append({"url": req.full_url, "metodo": req.get_method(),
                        "auth": req.get_header("Authorization"), "corpo": corpo})
        return _Resposta(respostas.pop(0))

    monkeypatch.setattr(chamado.urllib.request, "urlopen", urlopen)
    monkeypatch.setattr(chamado, "_env_local", lambda: _EnvFalso())
    monkeypatch.setattr(chamado, "OUT", str(tmp_path / "saida"))
    return pedidos, respostas


def _git_repo(raiz):
    raiz.mkdir(parents=True, exist_ok=True)
    subprocess.run(["git", "init", "-q", str(raiz)], check=True)
    return raiz


def _arquivo(caminho, texto="x\n"):
    caminho.parent.mkdir(parents=True, exist_ok=True)
    caminho.write_text(texto, encoding="utf-8")
    return caminho


MEMORIA = {
    "chamado": {"id": 600, "status": "aberto", "aberto_em": "2026-12-09 10:00:00", "lid": "1@lid"},
    "pendencia": None,
    "notas": [{"id": 7, "ticket_id": 600, "tipo": "nota", "texto": "operador olhou", "ref": None,
               "autor": "admin", "criado_em": "2026-12-09 11:00:00"}],
    "problemas": [{"id": 3, "titulo": "Partner Center 500", "classe": "bug", "estado": "aberto",
                   "prioridade": "P2", "orientacao": None, "bugs": []}],
    "anteriores": [{"id": 560, "status": "fechado", "aberto_em": "2026-12-01 09:00:00", "pendencia": None,
                    "problemas": [],
                    "notas": [{"id": 1, "ticket_id": 560, "tipo": "triagem",
                               "texto": "Veredito: 1 bug novo no DSG\nresto do resumo",
                               "ref": "retrobatnew:docs/triagem/registros/2026-12-09_1020_triagem-chamados_chamado-560.md",
                               "autor": "skill:triagem-chamados", "criado_em": "2026-12-09 13:38:56"}]}],
    "anteriores_truncado": False,
    "telemetria": {"status": "sem_conta", "motivo": "sem conta"},
}


def test_memoria_mostra_triagem_anterior(rede, capsys):
    """EARS-35: antes de investigar, a skill relata a triagem anterior (data, veredito, registro),
    mesmo quando ela foi feita num chamado anterior da mesma pessoa."""
    pedidos, respostas = rede
    respostas.append(MEMORIA)
    chamado.cmd_memoria("600")
    out = capsys.readouterr().out

    assert pedidos[0]["metodo"] == "GET"
    assert pedidos[0]["url"].endswith("/diag/support-memory/600")
    assert pedidos[0]["auth"] == "Bearer " + SEGREDO
    assert "TRIAGEM ANTERIOR: 2026-12-09 13:38:56 (chamado #560" in out
    assert "Veredito: 1 bug novo no DSG" in out
    assert "resto do resumo" not in out
    assert "registro: retrobatnew:docs/triagem/registros/2026-12-09_1020_triagem-chamados_chamado-560.md" in out
    assert "#3 [bug/aberto] P2  Partner Center 500" in out
    assert SEGREDO not in out


def test_memoria_sem_triagem_diz_nenhuma(rede, capsys):
    _, respostas = rede
    m = dict(MEMORIA, anteriores=[])
    respostas.append(m)
    chamado.cmd_memoria(600)
    assert "TRIAGEM ANTERIOR: nenhuma" in capsys.readouterr().out


def test_triagem_anterior_prefere_a_mais_nova():
    m = dict(MEMORIA, notas=MEMORIA["notas"] + [
        {"id": 9, "ticket_id": 600, "tipo": "triagem", "texto": "Veredito: segunda", "ref": "r2",
         "autor": "skill:triagem-chamados", "criado_em": "2026-12-10 08:00:00"}])
    t = chamado.triagem_anterior(m)
    assert t["id"] == 9 and t["ticket_id"] == 600


def test_triagem_anterior_ordena_data_rfc1123_da_rota():
    """A rota devolve `Wed, 09 Dec 2026 ...` (Flask). Por string, `Thu, 10 Dec` < `Wed, 09 Dec`."""
    notas = [{"id": 1, "tipo": "triagem", "texto": "Veredito: velha", "criado_em": "Wed, 09 Dec 2026 13:38:56 GMT"},
             {"id": 2, "tipo": "triagem", "texto": "Veredito: nova", "criado_em": "Thu, 10 Dec 2026 08:00:00 GMT"}]
    t = chamado.triagem_anterior({"chamado": {"id": 1}, "notas": notas, "anteriores": []})
    assert t["id"] == 2


def _entrada(tmp_path, **extra):
    rb = _git_repo(tmp_path / "retrobatnew" / "source")
    registro = _arquivo(rb / "docs" / "triagem" / "registros" / "2026-12-09_1500_triagem-chamados_chamado-600.md")
    dsg = _git_repo(tmp_path / "digitalstoregamesproject")
    bug = _arquivo(dsg / "docs" / "modules" / "chatbot-whatsapp" / "bugs" / "2026-12-09-x.md")
    e = {"chamado": 600, "registro": str(registro), "veredito": "1 achado: bug novo no DSG",
         "texto": "descartado: nada", "bugs": [{"projeto": "digitalstoregamesproject", "doc": str(bug),
                                                "titulo": "Partner Center 500"}],
         "ligar": [3], "pendencia": "esperar o cliente mandar o print"}
    e.update(extra)
    arq = tmp_path / "triagem.json"
    arq.write_text(json.dumps(e), encoding="utf-8")
    return str(arq)


def test_gravar_triagem_monta_nota_vinculos_e_pendencia(rede, tmp_path, capsys):
    """EARS-36: a nota `triagem` com `ref` = o registro e `Veredito:` na primeira linha, um
    `problema_do_bug` por bug com `chamado`, o `ligar` e a pendencia. Sem --executar, so ensaio;
    o segredo vai no cabecalho e nunca na saida."""
    pedidos, respostas = rede
    respostas.append({"dry_run": True, "autor": "skill:triagem-chamados",
                      "results": [{"i": i, "op": "x", "ok": True, "faria": "gravar"} for i in range(4)]})
    chamado.cmd_gravar_triagem(_entrada(tmp_path))
    out = capsys.readouterr().out

    p = pedidos[0]
    assert p["metodo"] == "POST" and p["url"].endswith("/diag/support-memory/apply")
    assert p["auth"] == "Bearer " + SEGREDO
    corpo = p["corpo"]
    assert corpo["skill"] == "triagem-chamados"
    assert corpo["dry_run"] is True
    ref = "retrobatnew:docs/triagem/registros/2026-12-09_1500_triagem-chamados_chamado-600.md"
    nota, prob, ligar, pend = corpo["ops"]
    assert nota == {"op": "nota", "ticket_id": 600, "tipo": "triagem", "ref": ref,
                    "texto": "Veredito: 1 achado: bug novo no DSG\ndescartado: nada"}
    assert nota["texto"].split("\n")[0].startswith("Veredito: ")
    assert prob == {"op": "problema_do_bug", "projeto": "digitalstoregamesproject",
                    "bug": "docs/modules/chatbot-whatsapp/bugs/2026-12-09-x.md",
                    "titulo": "Partner Center 500", "classe": "bug", "chamado": 600}
    assert ligar == {"op": "ligar", "issue_id": 3, "ticket_id": 600}
    assert pend == {"op": "pendencia", "ticket_id": 600, "texto": "esperar o cliente mandar o print", "ref": ref}
    assert "ENSAIO" in out
    assert SEGREDO not in out
    gravado = io.open(os.path.join(chamado.OUT, "gravar-triagem.json"), encoding="utf-8").read()
    assert SEGREDO not in gravado


def test_gravar_triagem_executar_manda_dry_run_false(rede, tmp_path, capsys):
    pedidos, respostas = rede
    respostas.append({"dry_run": False, "autor": "skill:triagem-chamados",
                      "results": [{"i": 0, "op": "nota", "ok": True, "fez": "gravou", "id": 5},
                                  {"i": 1, "op": "problema_do_bug", "ok": True, "fez": "gravou", "id": 3},
                                  {"i": 2, "op": "ligar", "ok": True, "fez": "nada"},
                                  {"i": 3, "op": "pendencia", "ok": True, "fez": "gravou", "id": 6}]})
    chamado.cmd_gravar_triagem(_entrada(tmp_path), executar=True)
    assert pedidos[0]["corpo"]["dry_run"] is False
    assert "problema #3" in capsys.readouterr().out


def test_pendencia_null_conclui_e_ausente_recusa(rede, tmp_path):
    ops = chamado.montar_lote(json.load(io.open(_entrada(tmp_path, pendencia=None), encoding="utf-8")))
    assert ops[-1] == {"op": "concluir_pendencia", "ticket_id": 600}

    e = json.load(io.open(_entrada(tmp_path), encoding="utf-8"))
    del e["pendencia"]
    with pytest.raises(SystemExit) as exc:
        chamado.montar_lote(e)
    assert "pendencia" in str(exc.value)


def test_registro_fora_da_pasta_de_registros_recusa(tmp_path):
    rb = _git_repo(tmp_path / "retrobatnew" / "source")
    outro = _arquivo(rb / "docs" / "outro.md")
    with pytest.raises(SystemExit):
        chamado.montar_lote({"chamado": 1, "registro": str(outro), "veredito": "v", "pendencia": None})


def test_nota_acima_do_limite_recusa_antes_da_rota(tmp_path):
    e = json.load(io.open(_entrada(tmp_path, texto="a" * 5000), encoding="utf-8"))
    with pytest.raises(SystemExit) as exc:
        chamado.montar_lote(e)
    assert "4000" in str(exc.value)


def test_bug_do_retrobatnew_sai_relativo_ao_topo_git(tmp_path):
    """Porta 2b: no retrobatnew o topo git e `source`, entao `source/docs/bugs/x.md` sai como
    `docs/bugs/x.md` -- nunca digitado."""
    rb = _git_repo(tmp_path / "retrobatnew" / "source")
    doc = _arquivo(rb / "docs" / "bugs" / "x.md")
    assert chamado.relativo_ao_topo(str(doc)) == "docs/bugs/x.md"


def test_401_diz_a_origem_e_nao_o_segredo(monkeypatch, tmp_path):
    def urlopen(req, timeout=None):
        raise chamado.urllib.error.HTTPError(req.full_url, 401, "x", {}, io.BytesIO(b"{}"))

    monkeypatch.setattr(chamado.urllib.request, "urlopen", urlopen)
    monkeypatch.setattr(chamado, "_env_local", lambda: _EnvFalso())
    with pytest.raises(SystemExit) as exc:
        chamado.cmd_memoria(1)
    msg = str(exc.value)
    assert "401" in msg and ".env" in msg and SEGREDO not in msg
