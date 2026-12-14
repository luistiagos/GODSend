const test = require("node:test");
const assert = require("node:assert/strict");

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
