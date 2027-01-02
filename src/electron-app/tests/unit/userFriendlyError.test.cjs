const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {
  formatErrorForUser,
  hasTechnicalErrorLeak,
} = require("../../infrastructure/userFriendlyError.js");

test("traduz erros de rede e backend local sem expor errno, portas ou URLs", () => {
  const err = new Error("ECONNREFUSED ao contatar o servidor local em http://127.0.0.1:8080/browse");
  const msg = formatErrorForUser(err, { area: "browse" });
  assert.equal(hasTechnicalErrorLeak(msg), false, msg);
  assert.match(msg, /Tentar de novo/i);

  const timeoutMsg = formatErrorForUser("ETIMEDOUT: o servidor local nao respondeu em 120s", { area: "queue" });
  assert.equal(hasTechnicalErrorLeak(timeoutMsg), false, timeoutMsg);
  assert.match(timeoutMsg, /Aguarde alguns segundos|tente novamente/i);
});

test("traduz erros de IP/FTP do Xbox 360 com instrucoes praticas para leigos", () => {
  const noIp = formatErrorForUser("No Xbox IP configured. Set it in Settings.", { area: "library" });
  assert.equal(hasTechnicalErrorLeak(noIp), false, noIp);
  assert.match(noIp, /Configurações/i);

  const ftpDown = formatErrorForUser("FTP connect: dial tcp 192.168.1.55:21: connectex: No connection could be made", { area: "ftp" });
  assert.equal(hasTechnicalErrorLeak(ftpDown), false, ftpDown);
  assert.match(ftpDown, /Aurora/i);

  const ftpAuth = formatErrorForUser("530 Login incorrect", { area: "ftp" });
  assert.equal(hasTechnicalErrorLeak(ftpAuth), false, ftpAuth);
  assert.match(ftpAuth, /usuário ou a senha/i);
});

test("traduz erros de espaco em disco, FAT32, permissoes e dispositivo desconectado", () => {
  const pcSpace = formatErrorForUser(
    "Não há espaço no disco do PC (C:) para extrair o jogo: são necessários 7.50 GB e há 1.20 GB livres.",
    { area: "queue" },
  );
  assert.equal(hasTechnicalErrorLeak(pcSpace), false, pcSpace);
  assert.match(pcSpace, /espaço/i);

  const fat32 = formatErrorForUser(
    "formato XEX possui arquivo de 5.10 GB (pack.pak) incompativel com pendrive FAT32 (limite 4 GB)",
    { area: "queue" },
  );
  assert.equal(hasTechnicalErrorLeak(fat32), false, fat32);
  assert.match(fat32, /GOD/i);

  const perm = formatErrorForUser("EACCES: permission denied, open 'E:\\Games\\x.xex'", { area: "local-files", driveRoot: "E:\\" });
  assert.equal(hasTechnicalErrorLeak(perm), false, perm);
  assert.match(perm, /antivírus/i);
  assert.match(perm, /\(E:\)/);
});

test("traduz erros de atualizacao, assets RXEA, ISO e login IA sem jargao", () => {
  const rxea = formatErrorForUser("RXEA multi-slot encoding failed — backend returned no data.", { area: "assets" });
  assert.equal(hasTechnicalErrorLeak(rxea), false, rxea);
  assert.match(rxea, /JPG ou PNG/i);

  const iso = formatErrorForUser("ISO2GOD failed: exit status 1", { area: "tools-iso" });
  assert.equal(hasTechnicalErrorLeak(iso), false, iso);
  assert.match(iso, /espaço livre|corrompido/i);

  const ia = formatErrorForUser("Invalid email or password (HTTP 401)", { area: "ia-login" });
  assert.equal(hasTechnicalErrorLeak(ia), false, ia);
  assert.match(ia, /E-mail ou senha/i);

  const updateHash = formatErrorForUser("Falha de integridade SHA-256. Esperado: abc...", { area: "update" });
  assert.equal(hasTechnicalErrorLeak(updateHash), false, updateHash);
  assert.match(updateHash, /baixar novamente/i);
});

test("nunca vaza mensagens tecnicas desconhecidas, JSON ou stack traces para a UI", () => {
  const rawSamples = [
    '{"state":"Error","message":"internal error"}',
    "TypeError: Cannot read properties of undefined (reading 'foo')",
    "spawn powershell.exe ENOENT",
    "HTTP 502: Bad Gateway at http://127.0.0.1:8080/saves/list",
    "GetLastError()=5 Access is denied",
  ];
  for (const sample of rawSamples) {
    const out = formatErrorForUser(sample, { area: "generic" });
    assert.equal(hasTechnicalErrorLeak(out), false, `vazou jargao em "${out}"`);
    assert.ok(out.length > 20);
  }
});

test("errno e extensao so casam como palavra inteira: 'veio', 'cheio' e 'preparar' nao viram USB nem arquivo danificado", () => {
  // Chamado #473 / telemetria 15109: a Fila trocava esta recusa por "confira a conexão USB" porque EIO casava com "veio".
  const releaseIncompleta =
    "release incompleta: Grand Theft Auto V + MOD Definitive Edition 1.5.1 ( COPIA E COLA ) exige o conteudo de instalacao do Disco 1 em Content/0000000000000000/545408A7/00000002, que nao veio no arquivo baixado nem esta no destino (faltam 545408A700000000, 545408A700000001, 545408A700000002, 545408A700000003)";
  const jaTraduzidasPeloGo = [
    "Esta versão do jogo veio com defeito do servidor de origem e não funciona no console. Tente escolher outra versão na lista.",
    "O arquivo baixado veio incompleto ou danificado e não pôde ser aberto. Clique em tentar novamente para baixar uma cópia nova.",
    "Não foi possível preparar os arquivos deste jogo (o arquivo pode estar danificado ou o disco do computador ficou cheio). Libere espaço no computador e tente novamente.",
  ];
  for (const msg of [releaseIncompleta, ...jaTraduzidasPeloGo]) {
    assert.equal(formatErrorForUser(msg, { area: "queue" }), msg);
  }

  assert.match(formatErrorForUser("EIO: i/o error, read", { area: "queue" }), /deixou de responder/);
  assert.match(formatErrorForUser("ENOENT: no such file or directory", { area: "queue" }), /deixou de responder/);
  assert.match(formatErrorForUser("Extract failed: rar header", { area: "queue" }), /incompleto ou danificado/);
  assert.match(formatErrorForUser("7z: Data Error in archive", { area: "queue" }), /incompleto ou danificado/);
  assert.match(formatErrorForUser("download stall detected", { area: "queue" }), /download pela internet/);
});

test("a frase leiga do Go para 'release incompleta' chega intacta na Fila", () => {
  // Literal espelha src/server/app/user_error.go::FormatErrorForUser (ramo "release incompleta"), com e sem o numero do disco.
  // [[electron-renderer-fila-mostra-erro-de-usb-para-release-incompleta-porque_2026-12-01T14-33]]
  const frases = [
    "Esta versão do jogo só funciona com o conteúdo de instalação do Disco 1, que não veio no arquivo baixado e não está no pendrive ou HD. Baixe também o Disco 1 deste jogo para o mesmo pendrive ou HD, ou escolha outra versão do jogo na lista, e tente novamente.",
    "Esta versão do jogo só funciona com o conteúdo de instalação de outro disco do jogo, que não veio no arquivo baixado e não está no pendrive ou HD. Baixe também esse disco para o mesmo pendrive ou HD, ou escolha outra versão do jogo na lista, e tente novamente.",
  ];
  for (const frase of frases) {
    assert.equal(formatErrorForUser(frase, { area: "queue" }), frase);
  }
});

test("a frase leiga do Go para 'nenhuma fonte tem o jogo' chega intacta na Fila", () => {
  // Literal espelha src/server/services/pipeline/fallback.go::noSourceHasGameMessage.
  // [[pipeline-jogo-nao-encontrado-em-nenhuma-fonte-mostra-mensagem-de-internet_2026-11-24T21-07]]
  const frase = "Este jogo não foi encontrado em nenhuma das fontes de download agora (nenhuma delas tem o arquivo disponível). Escolha outra versão do jogo na lista ou tente novamente mais tarde.";
  assert.equal(hasTechnicalErrorLeak(frase), false);
  assert.equal(formatErrorForUser(frase, { area: "queue" }), frase);
});

test("401/403 do archive.org nunca manda o cliente criar conta ou entrar em Configuracoes (chamado #541)", () => {
  // O app loga sozinho com a conta compartilhada; pedir conta ao cliente nao procede.
  const raws = [
    "HTTP 401 from archive.org: acesso recusado mesmo com a sessao da conta compartilhada (item restrito ou sessao nao autenticada) [cookie_do_usuario=nao]",
    "Download falhou em todas as fontes para Sonic Adventure 2 (digital): ia: Download failed: HTTP 403",
    "login required",
  ];
  for (const raw of raws) {
    const msg = formatErrorForUser(raw, { area: "queue" });
    assert.match(msg, /N[ãa]o precisa criar conta/, msg);
    assert.doesNotMatch(msg, /Entre com sua conta|conta gratuita|Internet Archive|Configura[çc][õo]es/i, msg);
    assert.equal(hasTechnicalErrorLeak(msg), false, msg);
  }
});

test("preserva mensagens amigaveis em portugues sem texto tecnico", () => {
  const friendly = "Este pendrive não tem espaço livre suficiente. Apague alguns jogos ou use um pendrive maior.";
  assert.equal(formatErrorForUser(friendly, { area: "queue" }), friendly);
});

test("erros de atualizacao separam acesso negado, arquivo em uso, disco cheio, pasta ausente e sao idempotentes", () => {
  const cases = [
    {
      raw: "Acesso negado ao gravar na pasta do executável (D:\\) [EPERM]: EPERM: operation not permitted",
      expect: /permissão|Downloads/i,
      forbid: /ainda estava em uso|conexão com a internet/i,
    },
    {
      raw: "copy-failed: O acesso ao caminho 'D:\\xboxcompanion.exe' foi negado. [wait=exited(1s/180s); target_wait=skipped(0s); swap=rename+copy; attempts=6(3s); lockers=none]",
      expect: /permissão|Downloads/i,
      forbid: /ainda estava em uso|conexão com a internet/i,
    },
    {
      raw: "copy-failed: O processo não pode acessar o arquivo 'C:\\Users\\u\\Downloads\\xboxcompanion.exe' porque ele está sendo usado por outro processo. [wait=exited(2s/180s); target_wait=skipped(0s); swap=rename+copy; attempts=120(60s); lockers=MsMpEng(pid=4120)]",
      expect: /ainda estava em uso/i,
      forbid: /permissão|conexão com a internet/i,
    },
    {
      raw: "o script de substituição começou mas não terminou (script ainda em execução, pid=4321, etapa=cleanup-old; o app foi reaberto antes de a troca concluir)",
      expect: /ainda estava em uso|reaberto/i,
      forbid: /conexão com a internet/i,
    },
    {
      raw: "A pasta ou unidade do executável não está acessível (D:\\) [ENOENT]: ENOENT: no such file or directory",
      expect: /não foi encontrado|Conecte o disco/i,
      forbid: /conexão com a internet/i,
    },
    {
      raw: "Espaço insuficiente no disco de destino (D:\\) [ENOSPC]: no space left on device",
      expect: /espaço livre suficiente/i,
      forbid: /conexão com a internet/i,
    },
    {
      raw: "Não foi possível iniciar o script de atualização (wmi: failed; cmd-start: spawn EPERM)",
      expect: /antivírus|bloqueou/i,
      forbid: /conexão com a internet/i,
    },
    {
      raw: "Este Xbox Companion foi aberto a partir de uma cópia temporária (C:\\Users\\u\\AppData\\Local\\Temp\\ns1.tmp\\app\\x.exe)",
      expect: /pasta temporária/i,
      forbid: /conexão com a internet/i,
    },
    {
      raw: "Falha de integridade SHA-256. Esperado: abc..., Calculado: def...",
      expect: /incompleto ou corrompido/i,
      forbid: /conexão com a internet/i,
    },
  ];

  for (const c of cases) {
    const first = formatErrorForUser(c.raw, { area: "update" });
    assert.equal(hasTechnicalErrorLeak(first), false, `vazou jargão em "${first}"`);
    assert.match(first, c.expect, `esperava ${c.expect} em "${first}"`);
    assert.doesNotMatch(first, c.forbid, `não esperava ${c.forbid} em "${first}"`);
    // AppUpdateModal passa res.error por formatErrorForUser uma segunda vez: precisa ser idempotente.
    const second = formatErrorForUser(first, { area: "update" });
    assert.equal(second, first, `segunda tradução corrompeu a mensagem: "${first}" -> "${second}"`);
  }
});

test("traduz download corrompido por hash divergente e lzma2 para orientacao leiga sem vazar termos tecnicos", () => {
  for (const raw of [
    "Download failed: persistir conclusao do download: download corrompido: hash SHA-256 divergente da fonte (local=aaaa fonte=bbbb instabilidade_leitura=sim)",
    "Extract failed: sevenzip: read error: lzma2: error reading: writeMatch: distance out of range",
  ]) {
    const got = formatErrorForUser(raw, { area: "queue" });
    assert.equal(hasTechnicalErrorLeak(got), false, `vazou jargão em "${got}"`);
    assert.match(got, /incompleto ou danificado/i);
    assert.doesNotMatch(got, /SHA-256|lzma2|writeMatch|Download failed/i);
  }
});

test("preserva mensagens amigaveis de pausa da fila por destino ausente ou trocado sem vazar termos tecnicos", () => {
  for (const msg of [
    "Conecte o pendrive/HD escolhido (D:) para continuar. A fila está pausada e retomará sozinha assim que ele for conectado.",
    "O pendrive/HD conectado em D: é outro dispositivo ou foi formatado. Reconecte o original ou clique em “Usar este dispositivo” para continuar a fila.",
    "O pendrive ou HD conectado não é o mesmo escolhido no início (pode ter sido trocado ou formatado). Reconecte o dispositivo original ou clique em tentar novamente para usar o dispositivo atual.",
  ]) {
    assert.equal(hasTechnicalErrorLeak(msg), false, `vazou jargão em "${msg}"`);
    assert.equal(formatErrorForUser(msg, { area: "queue" }), msg);
  }
});

test("particao que o Windows nao devolve: manda reiniciar e so diz que nada foi apagado com prova do script", () => {
  // Texto real do PowerShell 5.1 em portugues, com o nome do usuario trocado. O "530" no nome do arquivo
  // casaria com o padrao de senha de FTP se este caso nao viesse antes.
  const raw = (last) => [
    "=== xenia-ntfs E: (format=true) ===",
    "Get-Partition : Nenhum objeto MSFT_Partition encontrado com a propriedade 'DriveLetter' igual a 'E'. Verifique o valor ",
    "da propriedade e tente de novo.",
    "No C:\\Users\\cliente\\AppData\\Local\\Temp\\godsend_xenia_ntfs_1798530892798.ps1:161 caractere:16",
    "    + CategoryInfo          : ObjectNotFound: (E:Char) [Get-Partition], CimJobException",
    "    + FullyQualifiedErrorId : CmdletizationQuery_NotFound_DriveLetter,Get-Partition",
    ...last,
  ].join("\n");
  const ctx = { area: "drive-maintenance", driveRoot: "E:\\" };
  const intact = formatErrorForUser(new Error(raw(["Formatacao iniciada nesta tentativa: nao"])), ctx);
  const formatted = formatErrorForUser(new Error(raw(["Formatacao iniciada nesta tentativa: sim"])), ctx);
  const unknown = formatErrorForUser(new Error(raw([])), ctx);

  assert.match(intact, /Esta tentativa não apagou nada\./);
  assert.match(formatted, /já foi formatado/);
  for (const msg of [formatted, unknown]) assert.doesNotMatch(msg, /não apagou/, msg);
  for (const msg of [intact, formatted, unknown]) {
    assert.match(msg, /pendrive ou HD \(E:\)/);
    assert.match(msg, /Reinicie o computador, conecte só esse pendrive ou HD/);
    assert.match(msg, /teste com outro pendrive ou HD/);
    assert.doesNotMatch(msg, /pasta|antivírus|parti[cç][aã]o|MSFT|senha/i);
    assert.equal(hasTechnicalErrorLeak(msg), false, msg);
    assert.equal(formatErrorForUser(msg, ctx), msg, "a tela traduz de novo o que o IPC ja traduziu");
  }
});

test("save ou arquivo que nao chegou inteiro por FTP chega a tela com o texto do servidor", () => {
  const go = fs.readFileSync(path.join(__dirname, "../../../server/infrastructure/ftp/manager.go"), "utf8");
  const messages = [...go.matchAll(/errFileNot(?:Delivered|Stored)\s*=\s*errors\.New\("([^"]+)"\)/g)].map((m) => m[1]);
  assert.equal(messages.length, 2);
  for (const message of messages) {
    for (const area of ["saves", "ftp", "queue", "library", "assets"]) {
      assert.equal(formatErrorForUser(message, { area }), message);
    }
    // auroraLibraryHandlers.ts poe um prefixo no erro e, ao exportar, junta o dos dois bancos.
    for (const raw of [`Download content.db failed: ${message}`, `${message} ${message}`]) {
      assert.equal(formatErrorForUser(raw, { area: "library" }), message);
    }
  }
});

test("respostas cruas de protocolo FTP nunca vazam para a tela", () => {
  for (const raw of [
    "426 Connection interrupted",
    "550 Connection interrupted",
    "RETR /Hdd1/Content/save: 425 Can't open data connection",
    "DELE /Hdd1/Content/save: 450",
  ]) {
    for (const area of ["saves", "ftp", "queue"]) {
      const msg = formatErrorForUser(raw, { area });
      assert.equal(hasTechnicalErrorLeak(msg), false, `${area} vazou: ${msg}`);
      assert.notEqual(msg, raw);
    }
  }
});

// [[electron-main-palavra-dele-vira-texto-tecnico-e-a-tela-manda-desconectar-o-hd-ao-ejetar_2026-12-31T20-51]]
test("a palavra \"dele\" nao e confundida com o comando DELE do FTP", () => {
  const message = "O Windows ainda está finalizando a gravação no dispositivo (E:). Aguarde alguns segundos, feche pastas abertas dele e tente ejetar novamente.";
  assert.equal(formatErrorForUser(message, { area: "drive-maintenance", driveRoot: "E:\\" }), message);
});

test("copia ou mudanca incompleta entre unidades do Xbox chega a tela com o texto do servidor", () => {
  const go = fs.readFileSync(path.join(__dirname, "../../../server/infrastructure/ftp/manager.go"), "utf8");
  const messages = [...go.matchAll(/(?:download|upload)IncompleteMsg\s*=\s*"([^"]+)"/g)].map((m) => m[1]);
  assert.equal(messages.length, 2);
  for (const message of messages) {
    for (const area of ["library", "queue", "ftp"]) {
      assert.equal(formatErrorForUser(message, { area }), message);
    }
    assert.match(message, /tudo continua na unidade original/);
  }
  assert.match(messages[1], /espaço livre no destino/);
});

test("530 dentro de outro numero (nome de script, hex de arquivo GOD) nao vira erro de senha do FTP", () => {
  const script = formatErrorForUser(
    "Falha qualquer em C:/Users/cliente/AppData/Local/Temp/godsend_xenia_ntfs_1798530892798.ps1:12 caractere:3",
    { area: "drive-maintenance" },
  );
  const hex = formatErrorForUser("FTP upload: STOR F2A1B5309C: 426 Connection interrupted", { area: "queue" });
  for (const msg of [script, hex]) assert.doesNotMatch(msg, /senha/i, msg);
  assert.match(formatErrorForUser("530 Login incorrect", { area: "ftp" }), /usuário ou a senha/i);
});

// [[xbox-one-series-mensagens-proprias-do-preparo-nunca-chegam-a-tela_2026-12-29T17-55]]
test("paradas do script do preparo Xbox One/Series chegam a tela com a propria orientacao, sem GUID nem caminho", () => {
  // Texto real do PowerShell 5.1 em portugues (catch do script, Out-String quebra na coluna ~120), com o nome do
  // usuario trocado. O 530 no nome do arquivo e de proposito.
  const psError = (message, code, category, idLines) => [
    "=== xenia-ntfs E: (format=false) ===",
    ...message,
    "No C:\\Users\\cliente\\AppData\\Local\\Temp\\godsend_xenia_ntfs_1798530892798.ps1:257 caractere:5",
    `+     throw ${code}`,
    "+     ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~",
    `    + CategoryInfo          : OperationStopped: (${category}:String) [], RuntimeException`,
    ...idLines,
    "Formatacao iniciada nesta tentativa: nao",
  ].join("\n");
  const changed = psError(
    [
      "A unidade E: mudou antes do preparo. Esperado: \\\\?\\Volume{11111111-2222-3333-4444-555555555555}\\; atual:",
      "\\\\?\\Volume{aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee}\\",
    ],
    "\"A unidade $($targetLetter): mudou antes do preparo. Esperado ...",
    "A unidade E: mu...-eeeeeeeeeeee}\\",
    [
      "    + FullyQualifiedErrorId : A unidade E: mudou antes do preparo. Esperado: \\\\?\\Volume{11111111-2222-3333-4444-555555",
      "   555555}\\; atual: \\\\?\\Volume{aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee}\\",
    ],
  );
  const notNtfs = psError(
    ["O dispositivo em E: está em exFAT, e não em NTFS. Marque 'Formatar e preparar do zero' para convertê-lo para NTFS."],
    "\"O dispositivo em $($targetLetter): está em $($curVol.FileSys ...",
    "O dispositivo e...ê-lo para NTFS.",
    [
      "    + FullyQualifiedErrorId : O dispositivo em E: está em exFAT, e não em NTFS. Marque 'Formatar e preparar do zero' p",
      "   ara convertê-lo para NTFS.",
    ],
  );
  const ctx = { area: "drive-maintenance", driveRoot: "E:\\" };
  const general = formatErrorForUser("", ctx);
  const screens = {
    changed: formatErrorForUser(new Error(changed), ctx),
    notNtfs: formatErrorForUser(new Error(notNtfs), ctx),
  };

  assert.match(screens.changed, /pendrive ou HD \(E:\) mudou depois que você o escolheu/);
  assert.match(screens.changed, /Clique em Atualizar, escolha ele de novo/);
  assert.match(screens.notNtfs, /pendrive ou HD \(E:\) não está em NTFS, o formato que o Xbox One\/Series precisa/);
  assert.match(screens.notNtfs, /Na tela “Preparar USB \(Xbox One \/ Series\)”/);
  assert.match(screens.notNtfs, /“Formatar e preparar do zero \(NTFS\)”/);
  assert.match(screens.notNtfs, /formatar apaga tudo o que está nele/);
  for (const msg of Object.values(screens)) {
    assert.notEqual(msg, general);
    assert.match(msg, /Esta tentativa não apagou nada\./);
    assert.doesNotMatch(msg, /senha|usuário|Volume\{|[0-9a-f]{8}-|#\d|icacls|exFAT|caractere/i, msg);
    assert.equal(hasTechnicalErrorLeak(msg), false, msg);
    assert.equal(formatErrorForUser(msg, ctx), msg, "a tela traduz de novo o que o IPC ja traduziu");
  }
});

test("paradas do orquestrador do preparo Xbox One/Series (depois do script) dao orientacao propria, sem SID, Deny nem GPT", () => {
  // Frases de xboxOneSeriesUsbService.ts::prepareXboxOneSeriesDevice, com reasons reais de
  // xboxOneSeriesDiskLayoutPolicy.ts e ntfsAclVerifier.ts.
  const ctx = { area: "drive-maintenance", driveRoot: "E:\\" };
  const general = formatErrorForUser("", ctx);
  const raws = {
    access: "O Windows ainda não liberou o acesso à unidade E:\\. Reconecte o dispositivo e tente novamente.",
    layout:
      "O dispositivo não ficou no formato NTFS esperado para o Xbox One / Series: O disco está em RAW, e precisa ser MBR ou GPT. " +
      "Discos acima de 2 TB precisam usar tabela GPT para aproveitar toda a capacidade no Xbox One / Series.",
    acl:
      "As permissões do Xbox Modo Desenvolvedor não puderam ser confirmadas no dispositivo. " +
      "A raiz do dispositivo não recebeu permissão Controle Total para ALL APPLICATION PACKAGES (S-1-15-2-1). " +
      "Existe uma regra de negação (Deny) bloqueando o acesso do Xbox nas permissões NTFS do dispositivo.",
    aclProbe:
      "As permissões do Xbox Modo Desenvolvedor não puderam ser confirmadas no dispositivo. " +
      "Não foi possível gravar o arquivo de teste na pasta Games: EPERM: operation not permitted, open 'E:\\Games\\.xbox-companion-acl-probe-1798530892798.tmp'",
  };
  const screens = Object.fromEntries(Object.entries(raws).map(([k, raw]) => [k, formatErrorForUser(new Error(raw), ctx)]));

  assert.match(screens.access, /liberou o seu pendrive ou HD \(E:\)/);
  assert.match(screens.access, /Desconecte e conecte ele de novo/);
  assert.match(screens.access, /clique em Atualizar/);
  assert.match(
    formatErrorForUser(new Error(raws.access), { area: "drive-maintenance" }),
    /pendrive ou HD \(E:\)/,
    "sem driveRoot a letra vem da propria frase",
  );
  assert.match(screens.layout, /não ficou no formato que o Xbox One\/Series lê/);
  assert.match(screens.layout, /na tela “Preparar USB \(Xbox One \/ Series\)”/);
  assert.match(screens.layout, /“Formatar e preparar do zero \(NTFS\)”/);
  assert.match(screens.layout, /formatar apaga tudo o que está nele/);
  for (const k of ["acl", "aclProbe"]) {
    assert.match(screens[k], /não deixou conferir no seu pendrive ou HD \(E:\) as permissões/);
    assert.match(screens[k], /Pause o antivírus/);
    assert.match(screens[k], /acesso controlado a pastas/);
    assert.match(screens[k], /“Corrigir permissões \(Xenia\)”/);
    assert.match(screens[k], /na tela “Preparar USB \(Xbox One \/ Series\)”/);
  }
  assert.equal(new Set(Object.values(screens)).size, 3, "acl e aclProbe dao o mesmo texto; as outras, cada uma o seu");
  for (const msg of Object.values(screens)) {
    assert.notEqual(msg, general);
    assert.doesNotMatch(msg, /S-1-15|Deny|GPT|MBR|ACL|EPERM|APPLICATION PACKAGES|[A-Za-z]:\\/, msg);
    assert.equal(hasTechnicalErrorLeak(msg), false, msg);
    assert.equal(formatErrorForUser(msg, ctx), msg, "a tela Jogos Instalados traduz de novo o que o IPC ja traduziu");
  }
});

// [[ftp-envio-dos-scripts-da-aurora-para-em-could-not-create-file-investigacao_2026-12-30T15-40]]
test("o 550 dos scripts com o sufixo da pasta de destino vira mensagem propria, nao a de rede", () => {
  const network = formatErrorForUser('upload GODSend.ini: 550 "Could not create file"', { area: "ftp" });
  assert.match(network, /pela rede/);
  const cases = [
    ['upload GODSend.ini: 550 "Could not create file" [destino: pasta nao existe; unidades: Usb0]', /pasta da Aurora não foi encontrada no HD do console nem no pendrive/],
    ['upload GODSend.ini: 550 "Could not create file" [destino: pasta existe; unidades: Hdd1, Usb0]', /não deixou gravar os arquivos da loja na pasta da Aurora/],
    [
      'upload GODSend.ini: 550 "Could not create file" [destino: pasta nao existe; unidades: Usb0] | nova tentativa em /Usb0/Aurora/User/Scripts/Utility/GODSend: upload GODSend.ini: 550 "Could not create file" [destino: pasta existe; unidades: Usb0]',
      /não deixou gravar os arquivos da loja/,
    ],
  ];
  for (const [raw, expected] of cases) {
    const msg = formatErrorForUser(raw, { area: "ftp" });
    assert.match(msg, expected, raw);
    assert.notEqual(msg, network);
    assert.equal(hasTechnicalErrorLeak(msg), false, msg);
    // SettingsPage.tsx::handleFtpUpload formats the handler's text once more.
    assert.equal(formatErrorForUser(msg, { area: "ftp" }), msg);
  }
});
