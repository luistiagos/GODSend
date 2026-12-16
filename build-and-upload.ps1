<#
.SYNOPSIS
    Build portable + upload to HuggingFace (versioned) and R2 (unversioned distribution).

.DESCRIPTION
    Passo a passo completo, para cada arquitetura pedida em -Arch (padrao: x64 e ia32):

    0. VERSAO
       - Se a versao do package.json nao for maior que a do version.json publicado, sobe o
         patch e grava nos 4 lugares (package.json, src/electron-app/package.json,
         src/server/main.go, aurora-scripts/main.lua). O app so oferece versao maior:
         republicar o mesmo numero deixa de fora quem ja o tem.
       - Na main, commita so esses 4 arquivos, antes do build.

    1. BUILD
       - Executa npm run build:server na raiz do projeto (gera o backend x64 e ia32)
       - x64:  npm run build:electron:win:portable:x64  -> dist/xbox-360-companion-Portable-<VERSION>.exe
       - ia32: npm run build:electron:win:portable:ia32 -> dist/xbox-360-companion-Portable-<VERSION>-ia32.exe

    2. UPLOAD PARA HUGGINGFACE (historico versionado)
       - Repo: luisluis123/versions (dataset)
       - Pasta: XBOX360Companion/
       - Arquivos: xbox-360-companion-Portable-<VERSION>.exe (x64) e
                   xbox-360-companion-Portable-<VERSION>-ia32.exe (32 bits)
       - Token: lido do build.properties (HF_TOKEN)
       - URL: https://huggingface.co/datasets/luisluis123/versions/tree/main/XBOX360Companion/

    3. UPLOAD PARA R2 (distribuicao - sempre sobrescreve)
       - x64 como xboxcompanion.exe, 32 bits como xboxcompanion32.exe
         (na pasta XBOX360Companion/ e na raiz do bucket)
       - Envia via rclone para o bucket "versions" no Cloudflare R2
       - Remove o temporario apos verificar

    4. ANUNCIO (version.json)
       - Campos de topo = build x64 (o que todo app antigo le).
       - Bloco "ia32" = build 32 bits. A copia 32 bits so atualiza por ele
         (autoUpdateService.ts::selectManifestBuild); sem ele, nao atualiza.
       - O version.json publicado e MESCLADO: publicar so uma arquitetura preserva
         o bloco da outra.

    5. POS-PUBLICACAO (so na main e com o anuncio feito; falha aqui so avisa)
       - Tag publicado/<VERSION> no commit que foi compilado.
       - Gerador do pipeline: leva os bugs testados a no-ar/ ou concluido/ e commita docs/.
       - Push da main e da tag.
       - Verificacao dos problemas conhecidos (tela whatsapp-problemas).

.PARAMETER Arch
    x64, ia32 ou all (padrao). Publicar so ia32 exige que o version.json publicado ja
    exista, porque os campos de topo (x64) vem dele.

.PARAMETER SkipBuild
    Pula o build (usa portable existente em dist/).
    Recusa se essa versao ja foi publicada: o numero esta dentro do .exe.

.PARAMETER SkipHF
    Pula upload para HuggingFace.

.PARAMETER SkipR2
    Pula upload para R2.

.PARAMETER PortablePath
    Caminho customizado para o portable. So com uma arquitetura em -Arch.

.PARAMETER DryRun
    Nao envia nada: confere os arquivos, le o version.json publicado e mostra o
    version.json que seria publicado.

.EXAMPLE
    .\build-and-upload.ps1
    Executa tudo: build + HF + R2, x64 e 32 bits.

.EXAMPLE
    .\build-and-upload.ps1 -SkipBuild
    Usa os portables existentes e faz upload para ambos.

.EXAMPLE
    .\build-and-upload.ps1 -Arch ia32 -SkipBuild -DryRun
    Mostra o version.json que publicar so o 32 bits produziria.

.NOTES
    Pre-requisitos:
    - PowerShell 5.1+
    - Node.js 18+ com npm
    - rclone (winget install Rclone.Rclone) - necessario so para R2
    - huggingface_hub (pip install huggingface_hub) - necessario so para HF
    - Arquivo build.properties na raiz (veja build.properties.example) com os tokens
#>

[CmdletBinding()]
param(
    [ValidateSet("x64", "ia32", "all")]
    [string]$Arch = "all",
    [switch]$SkipBuild,
    [switch]$SkipHF,
    [switch]$SkipR2,
    [string]$PortablePath = "",
    [switch]$DryRun
)

$ErrorActionPreference = "Stop"

# ─── CONFIG ──────────────────────────────────────────
$PROJECT_ROOT = Split-Path -Parent $MyInvocation.MyCommand.Path
$PACKAGE_JSON = Join-Path $PROJECT_ROOT "package.json"
if (-not (Test-Path -LiteralPath $PACKAGE_JSON)) {
    throw "package.json nao encontrado em: $PACKAGE_JSON"
}

$VERSION = (Get-Content -LiteralPath $PACKAGE_JSON -Raw -Encoding UTF8 | ConvertFrom-Json).version
if (-not $VERSION) {
    throw "Nao foi possivel ler a versao em: $PACKAGE_JSON"
}

$DIST_DIR = Join-Path $PROJECT_ROOT "dist"
$ENV_FILE = Join-Path $PROJECT_ROOT "build.properties"

# Load build.properties
if (Test-Path -LiteralPath $ENV_FILE) {
    Get-Content -LiteralPath $ENV_FILE -Encoding UTF8 | ForEach-Object {
        if ($_ -match '^\s*([^#=]+)=(.*)\s*$') {
            $k = $matches[1].Trim()
            $v = $matches[2].Trim().Trim('"', "'")
            Set-Variable -Name $k -Value $v -Scope Script
        }
    }
}

# HuggingFace
$HF_REPO = if ($env:HF_REPO) { $env:HF_REPO } elseif ($Script:HF_REPO) { $Script:HF_REPO } else { "luisluis123/versions" }
$HF_REPO_TYPE = "dataset"
$HF_FOLDER = "XBOX360Companion"
$HF_TOKEN = if ($env:HF_TOKEN) { $env:HF_TOKEN } elseif ($Script:HF_TOKEN) { $Script:HF_TOKEN } else { "" }

# R2
$R2_CONFIG = Join-Path $PROJECT_ROOT "r2-config.json"
$DEFAULT_PUBLIC_BASE = "https://versions.digitalstoregames.com"

# Authenticode Code Signing
$SIGNING_CERT_PATH = if ($env:SIGNING_CERT_PATH) { $env:SIGNING_CERT_PATH } elseif ($Script:SIGNING_CERT_PATH) { $Script:SIGNING_CERT_PATH } else { "" }
$SIGNING_CERT_PASSWORD = if ($env:SIGNING_CERT_PASSWORD) { $env:SIGNING_CERT_PASSWORD } elseif ($Script:SIGNING_CERT_PASSWORD) { $Script:SIGNING_CERT_PASSWORD } else { "" }
$SIGNTOOL_PATH = if ($env:SIGNTOOL_PATH) { $env:SIGNTOOL_PATH } elseif ($Script:SIGNTOOL_PATH) { $Script:SIGNTOOL_PATH } else { "" }
$TIMESTAMP_SERVER = if ($env:TIMESTAMP_SERVER) { $env:TIMESTAMP_SERVER } elseif ($Script:TIMESTAMP_SERVER) { $Script:TIMESTAMP_SERVER } else { "http://timestamp.digicert.com" }

function Find-Signtool {
    if ($SIGNTOOL_PATH -and (Test-Path -LiteralPath $SIGNTOOL_PATH)) {
        return $SIGNTOOL_PATH
    }
    $cmd = Get-Command "signtool.exe" -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    $sdkRoots = @(
        "${env:ProgramFiles(x86)}\Windows Kits\10\bin",
        "${env:ProgramFiles}\Windows Kits\10\bin"
    )
    foreach ($root in $sdkRoots) {
        if (Test-Path $root) {
            $found = Get-ChildItem -Path $root -Filter "signtool.exe" -Recurse -ErrorAction SilentlyContinue |
                Where-Object { $_.FullName -match "x64|x86" } |
                Select-Object -First 1 -ExpandProperty FullName
            if ($found) { return $found }
        }
    }
    return $null
}

function Invoke-AuthenticodeSign {
    param(
        [Parameter(Mandatory=$true)][string]$FilePath,
        [string]$Description = "Xbox 360 Companion"
    )
    if (-not (Test-Path -LiteralPath $FilePath)) {
        return
    }

    if (-not $SIGNING_CERT_PATH) {
        Write-Host "[SIGN] Aviso: Nenhum certificado Authenticode configurado (SIGNING_CERT_PATH). O arquivo '$([System.IO.Path]::GetFileName($FilePath))' permanece sem assinatura digital." -ForegroundColor DarkYellow
        return
    }

    if (-not (Test-Path -LiteralPath $SIGNING_CERT_PATH)) {
        Write-Warning "[SIGN] Certificado configurado em SIGNING_CERT_PATH nao foi encontrado: $SIGNING_CERT_PATH"
        return
    }

    $signtool = Find-Signtool
    if (-not $signtool) {
        Write-Warning "[SIGN] signtool.exe nao encontrado no sistema. Instale o Windows SDK para assinar binarios."
        return
    }

    Write-Host "[SIGN] Assinando $([System.IO.Path]::GetFileName($FilePath)) com signtool..." -ForegroundColor Cyan
    $args = @("sign", "/f", $SIGNING_CERT_PATH)
    if ($SIGNING_CERT_PASSWORD) {
        $args += @("/p", $SIGNING_CERT_PASSWORD)
    }
    $args += @("/fd", "SHA256", "/tr", $TIMESTAMP_SERVER, "/td", "SHA256", "/d", $Description, $FilePath)

    $process = Start-Process -FilePath $signtool -ArgumentList $args -NoNewWindow -Wait -PassThru
    if ($process.ExitCode -eq 0) {
        Write-Host "[SIGN] OK: Assinatura digital aplicada com sucesso em $([System.IO.Path]::GetFileName($FilePath))" -ForegroundColor Green
    } else {
        Write-Warning "[SIGN] Falha ao assinar $FilePath (codigo de saida: $($process.ExitCode))"
    }
}

# Le o version.json publicado. $null quando nao existe ou nao responde.
function Get-PublishedManifest {
    param([string]$Url)
    try {
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        return Invoke-RestMethod -Uri "$Url`?t=$((Get-Date).Ticks)" -TimeoutSec 30 -Headers @{ 'Cache-Control' = 'no-cache' }
    } catch {
        Write-Host "  Aviso: nao foi possivel ler ${Url}: $($_.Exception.Message)" -ForegroundColor Yellow
        return $null
    }
}

# Versao a publicar: a local, se for maior que todas as publicadas; senao, a maior + 1 no patch.
# A local maior e usada como esta: subida no commit da correcao, ou publicacao anterior que falhou.
function Resolve-PublishVersion {
    param([string]$Current, [string[]]$Published, [switch]$SkipBuild)
    $max = $Published | Where-Object { $_ } | ForEach-Object { [version]$_ } | Sort-Object | Select-Object -Last 1
    if (-not $max) {
        throw "Nao foi possivel ler a versao publicada no version.json, entao nao da para garantir um numero novo. Nada foi publicado: confira a internet e rode de novo."
    }
    if ([version]$Current -gt $max) { return $Current }
    $next = "$($max.Major).$($max.Minor).$($max.Build + 1)"
    if ($SkipBuild) {
        throw "A versao $Current ja foi publicada (no ar: $max) e -SkipBuild nao muda o numero que esta dentro do .exe. Rode sem -SkipBuild para gerar a $next."
    }
    return $next
}

# Grava a versao nos 4 lugares obrigatorios. Confere todos antes de gravar o primeiro.
function Set-ProjectVersion {
    param([string]$Root, [string]$From, [string]$To)
    $places = [ordered]@{
        "package.json"                  = '"version": "{0}"'
        "src/electron-app/package.json" = '"version": "{0}"'
        "src/server/main.go"            = 'const appVersion = "{0}"'
        "aurora-scripts/main.lua"       = 'scriptVersion     = "{0}"'
    }
    $utf8 = New-Object System.Text.UTF8Encoding($false)
    $texts = [ordered]@{}
    foreach ($rel in $places.Keys) {
        $path = Join-Path $Root $rel
        $text = [System.IO.File]::ReadAllText($path, $utf8)
        $old = $places[$rel] -f $From
        if (([regex]::Matches($text, [regex]::Escape($old))).Count -ne 1) {
            throw "Versao $From nao encontrada uma unica vez em $rel (esperado: $old). Nada foi gravado: deixe os 4 arquivos com a mesma versao."
        }
        $texts[$path] = $text.Replace($old, ($places[$rel] -f $To))
    }
    foreach ($path in $texts.Keys) { [System.IO.File]::WriteAllText($path, $texts[$path], $utf8) }
}

function Invoke-ReleaseGit {
    param([string]$Root, [string[]]$GitArgs)
    $ErrorActionPreference = "Continue"  # o git escreve progresso no stderr
    & git -C $Root @GitArgs
    if ($LASTEXITCODE -ne 0) { throw "git $($GitArgs[0]) falhou (codigo $LASTEXITCODE)" }
}

$VERSION_FILES = @("package.json", "src/electron-app/package.json", "src/server/main.go", "aurora-scripts/main.lua")

# O commit que o .exe publicado contem, tirado ANTES do build: a tag nunca pode afirmar uma correcao
# commitada por outra sessao durante o build. $null fora da main: a publicacao segue sem tag.
function Get-ReleaseCommit {
    param([string]$Root, [string]$Version, [string[]]$CommitFiles, [switch]$SkipBuild)
    try {
        $branch = Invoke-ReleaseGit $Root @("rev-parse", "--abbrev-ref", "HEAD")
        if ($branch -ne "main") {
            Write-Host "AVISO: branch '$branch', nao main: a publicacao segue sem commit da versao, tag e atualizacao dos problemas" -ForegroundColor Yellow
            return $null
        }
        if ($CommitFiles) {
            Invoke-ReleaseGit $Root (@("commit", "-q", "-m", "chore(release): versao $Version", "--") + $CommitFiles) | Out-Host
        }
        # O portable ja pronto saiu do commit da versao ou de depois: o da versao nunca promete demais.
        if ($SkipBuild) { return Invoke-ReleaseGit $Root @("log", "-1", "--format=%H", "--", "package.json") }
        $dirty = @(Invoke-ReleaseGit $Root @("status", "--porcelain", "--untracked-files=no"))
        if ($dirty) {
            Write-Host "AVISO: mudancas sem commit entram no .exe, mas nao na tag:" -ForegroundColor Yellow
            $dirty | Select-Object -First 10 | Out-Host
        }
        return Invoke-ReleaseGit $Root @("rev-parse", "HEAD")
    } catch {
        Write-Host "AVISO: $($_.Exception.Message): a publicacao segue sem tag e sem atualizar os problemas" -ForegroundColor Yellow
        return $null
    }
}

# Depois do anuncio: tag, pastas dos bugs e tela de problemas conhecidos. A versao ja esta no ar, entao
# falha aqui so avisa. (docs/backlog/build-and-upload-cumpre-o-contrato-de-publicacao_2026-12-10.md)
function Complete-Release {
    param([string]$Root, [string]$Version, [string]$Commit, [string]$Pipeline, [string]$Problems)
    $ErrorActionPreference = "Continue"
    $tag = "publicado/$Version"
    try {
        if (Invoke-ReleaseGit $Root @("tag", "--list", $tag)) {
            $tagged = Invoke-ReleaseGit $Root @("rev-list", "-n", "1", $tag)
            if ($tagged -ne $Commit) { throw "a tag $tag ja existe em outro commit ($tagged); tag publicada nunca se move" }
        } else {
            Invoke-ReleaseGit $Root @("tag", "-a", $tag, $Commit, "-m", "Xbox 360 Companion $Version publicado") | Out-Host
        }
    } catch {
        Write-Host "AVISO: $($_.Exception.Message). Bugs e problemas nao foram atualizados." -ForegroundColor Yellow
        return
    }

    try {
        if (-not (Test-Path -LiteralPath $Pipeline)) { throw "gerador nao instalado nesta maquina: $Pipeline" }
        if (Invoke-ReleaseGit $Root @("status", "--porcelain", "--", "docs")) {
            throw "ha mudancas sem commit em docs/, e o commit das pastas as levaria junto"
        }
        & python $Pipeline gerar --finalizacao --projeto $Root | Out-Host
        if ($LASTEXITCODE -ne 0) { throw "o gerador saiu com codigo $LASTEXITCODE" }
        if (Invoke-ReleaseGit $Root @("status", "--porcelain", "--", "docs")) {
            Invoke-ReleaseGit $Root @("add", "-A", "--", "docs") | Out-Host
            Invoke-ReleaseGit $Root @("commit", "-q", "-m", "docs(bugs): pastas pela publicacao da $Version", "--", "docs") | Out-Host
        }
    } catch {
        Write-Host "AVISO: pastas dos bugs nao atualizadas: $($_.Exception.Message)" -ForegroundColor Yellow
    }

    foreach ($ref in @("main", "refs/tags/$tag")) {
        try { Invoke-ReleaseGit $Root @("push", "-q", "origin", $ref) | Out-Host }
        catch { Write-Host "AVISO: $ref nao foi enviado ao GitHub: $($_.Exception.Message)" -ForegroundColor Yellow }
    }

    if (Test-Path -LiteralPath $Problems) {
        & python $Problems --executar --gatilho xbox360-companion | Out-Host
        if ($LASTEXITCODE -ne 0) { Write-Host "AVISO: a verificacao dos problemas conhecidos saiu com codigo $LASTEXITCODE" -ForegroundColor Yellow }
    } else {
        Write-Host "AVISO: verificacao de problemas nao instalada nesta maquina: rode o scripts/bootstrap-maquina.ps1 do retrobatnew" -ForegroundColor Yellow
    }
}

# ─── STEP 0: VERSAO ─────────────────────────────────
# Sem R2 nada e anunciado ao app, entao o numero pode se repetir.
$releaseCommit = $null
if (-not $SkipR2) {
    # O endereco fixo que o app instalado le (autoUpdateService.ts).
    $announced = Get-PublishedManifest "$DEFAULT_PUBLIC_BASE/$HF_FOLDER/version.json"
    $announcedVersions = @()
    if ($Arch -ne "ia32") { $announcedVersions += $announced.version }
    if ($Arch -ne "x64") { $announcedVersions += $announced.ia32.version }

    if ($DryRun) {
        Write-Host "DRY-RUN: local $VERSION, publicada(s) $($announcedVersions -join ', '). A publicacao real sobe o patch se a local nao for maior." -ForegroundColor Yellow
    } else {
        $nextVersion = Resolve-PublishVersion -Current $VERSION -Published $announcedVersions -SkipBuild:$SkipBuild
        $bumpedFiles = @()
        if ($nextVersion -ne $VERSION) {
            $dirtyVersionFiles = & git -C $PROJECT_ROOT status --porcelain -- $VERSION_FILES
            Set-ProjectVersion -Root $PROJECT_ROOT -From $VERSION -To $nextVersion
            Write-Host "Versao $VERSION ja publicada: subiu para $nextVersion nos 4 arquivos" -ForegroundColor Green
            $VERSION = $nextVersion
            if ($dirtyVersionFiles) {
                Write-Host "AVISO: os arquivos de versao ja tinham mudanca sem commit: commite a $VERSION a mao" -ForegroundColor Yellow
            } else {
                $bumpedFiles = $VERSION_FILES
            }
        }
        $releaseCommit = Get-ReleaseCommit -Root $PROJECT_ROOT -Version $VERSION -CommitFiles $bumpedFiles -SkipBuild:$SkipBuild
    }
}

# Uma entrada por arquitetura publicada. O x64 mantem os nomes de sempre: e o que
# os apps antigos baixam e o link que o suporte manda.
$ALL_TARGETS = @(
    [PSCustomObject]@{
        Arch           = "x64"
        Label          = "x64"
        NpmScript      = "build:electron:win:portable:x64"
        PortableName   = "xbox-360-companion-Portable-$VERSION.exe"
        DistName       = "xboxcompanion.exe"
        PortablePath   = ""
    },
    [PSCustomObject]@{
        Arch           = "ia32"
        Label          = "32 bits"
        NpmScript      = "build:electron:win:portable:ia32"
        PortableName   = "xbox-360-companion-Portable-$VERSION-ia32.exe"
        DistName       = "xboxcompanion32.exe"
        PortablePath   = ""
    }
)
$TARGETS = @($ALL_TARGETS | Where-Object { $Arch -eq "all" -or $_.Arch -eq $Arch })

if ($PortablePath -and $TARGETS.Count -ne 1) {
    throw "-PortablePath so vale com uma arquitetura (-Arch x64 ou -Arch ia32)."
}
foreach ($t in $TARGETS) {
    $t.PortablePath = if ($PortablePath) { $PortablePath } else { Join-Path $DIST_DIR $t.PortableName }
}

# ─── HELPERS ─────────────────────────────────────────
function Print-Step {
    param([string]$Message, [string]$Color = "Cyan")
    Write-Host ""
    Write-Host "========================================" -ForegroundColor $Color
    Write-Host "  $Message" -ForegroundColor $Color
    Write-Host "========================================" -ForegroundColor $Color
}

# Chaves do R2 no AMBIENTE do rclone, nunca na linha de comando: a linha de comando de um processo e
# legivel por qualquer processo do usuario (Gerenciador de Tarefas, Win32_Process.CommandLine) e
# ferramentas de diagnostico a gravam em log (foi assim que as chaves vazaram em 2026-11-10). Durante a
# chamada saem as RCLONE_* herdadas: em DEBUG o rclone imprime o valor que leu do ambiente. No fim tudo
# volta ao que era, para a chave nao ficar no PowerShell de quem rodou o script.
# Uso: Invoke-R2Rclone $rclone $cfg <argumentos do rclone, sem as chaves>
function Invoke-R2Rclone {
    $exe = $args[0]
    $r2 = $args[1]
    $rcloneArgs = @($args | Select-Object -Skip 2)
    $herdadas = @(Get-ChildItem Env: | Where-Object { $_.Name -like 'RCLONE_*' } |
        ForEach-Object { [PSCustomObject]@{ Name = $_.Name; Value = $_.Value } })
    foreach ($v in $herdadas) { Remove-Item -LiteralPath "Env:$($v.Name)" }
    try {
        $env:RCLONE_S3_ACCESS_KEY_ID = $r2.accessKeyId
        $env:RCLONE_S3_SECRET_ACCESS_KEY = $r2.secretAccessKey
        & $exe @rcloneArgs
    } finally {
        Remove-Item -LiteralPath Env:RCLONE_S3_ACCESS_KEY_ID, Env:RCLONE_S3_SECRET_ACCESS_KEY -ErrorAction SilentlyContinue
        foreach ($v in $herdadas) { Set-Item -LiteralPath "Env:$($v.Name)" -Value $v.Value }
    }
}

function Find-Rclone {
    $cmd = Get-Command rclone -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }

    $candidate = Get-ChildItem -Path "$env:LOCALAPPDATA\Microsoft\WinGet\Packages" -Filter "rclone.exe" -Recurse -ErrorAction SilentlyContinue |
        Select-Object -First 1 -ExpandProperty FullName
    if ($candidate) { return $candidate }

    throw "rclone.exe not found. Install with: winget install Rclone.Rclone (then restart shell)."
}

# version.json novo: campos de topo do x64, bloco ia32 do 32 bits. A arquitetura que
# nao esta sendo publicada agora vem do manifesto publicado, sem mudanca.
function Merge-VersionManifest {
    param($Published, [hashtable]$Builds, [string]$Version, [string]$HfRepo, [string]$HfFolder)

    $releaseDate = Get-Date -Format "yyyy-MM-dd"
    $out = [ordered]@{}

    if ($Builds.ContainsKey("x64")) {
        $b = $Builds["x64"]
        $out.version     = $Version
        $out.versionCode = $Version
        $out.releaseDate = $releaseDate
        $out.channel     = "default"
        $out.downloadUrl = $b.Url
        $out.sha256      = $b.Sha256
        $out.size        = [long]$b.Size
        $out.notes       = "Xbox 360 Companion v$Version"
        $out.portableUrl = $b.Url
        $out.hfUrl       = "https://huggingface.co/datasets/$HfRepo/blob/main/$HfFolder/$($b.PortableName)"
    } else {
        if (-not $Published -or -not $Published.version) {
            throw "Publicando so o 32 bits, mas o version.json publicado nao foi lido: os campos de topo (x64) viriam vazios e quebrariam a atualizacao de todos os apps x64. Nada foi anunciado."
        }
        foreach ($p in $Published.PSObject.Properties) {
            if ($p.Name -ne "ia32") { $out[$p.Name] = $p.Value }
        }
    }

    if ($Builds.ContainsKey("ia32")) {
        $b = $Builds["ia32"]
        $out.ia32 = [ordered]@{
            version     = $Version
            releaseDate = $releaseDate
            downloadUrl = $b.Url
            sha256      = $b.Sha256
            size        = [long]$b.Size
            notes       = "Xbox 360 Companion v$Version (Windows 32 bits)"
            hfUrl       = "https://huggingface.co/datasets/$HfRepo/blob/main/$HfFolder/$($b.PortableName)"
        }
    } elseif ($Published -and $Published.ia32) {
        $out.ia32 = $Published.ia32
    }

    return ($out | ConvertTo-Json -Depth 6)
}

# ─── STEP 1: BUILD ──────────────────────────────────
if (-not $SkipBuild) {
    Print-Step "PASSO 1/4: Build do Portable ($VERSION, $(($TARGETS | ForEach-Object { $_.Label }) -join ' + '))"

    Write-Host "Executando npm run build:server..." -ForegroundColor Yellow
    Push-Location -LiteralPath $PROJECT_ROOT
    try {
        npm run build:server 2>&1
        if ($LASTEXITCODE -ne 0 -and $LASTEXITCODE -ne $null) {
            throw "npm build:server falhou com exit code $LASTEXITCODE"
        }

        Invoke-AuthenticodeSign (Join-Path $DIST_DIR "godsend.exe") "Xbox 360 Companion Backend"
        Invoke-AuthenticodeSign (Join-Path $DIST_DIR "godsend-windows-x64.exe") "Xbox 360 Companion Backend x64"
        Invoke-AuthenticodeSign (Join-Path $DIST_DIR "godsend-windows-ia32.exe") "Xbox 360 Companion Backend ia32"

        foreach ($t in $TARGETS) {
            Write-Host "Executando npm run $($t.NpmScript)..." -ForegroundColor Yellow
            npm run $t.NpmScript 2>&1
            if ($LASTEXITCODE -ne 0 -and $LASTEXITCODE -ne $null) {
                throw "npm $($t.NpmScript) falhou com exit code $LASTEXITCODE"
            }
        }
    } finally {
        Pop-Location
    }
} else {
    Print-Step "PASSO 1/4: Build (SKIPPED - usando portable existente)"
}

foreach ($t in $TARGETS) {
    if (-not (Test-Path -LiteralPath $t.PortablePath)) {
        throw "Portable $($t.Label) nao encontrado em: $($t.PortablePath)`nExecute sem -SkipBuild ou especifique -PortablePath"
    }
    Invoke-AuthenticodeSign $t.PortablePath "Xbox 360 Companion Portable"
    $fileSize = (Get-Item -LiteralPath $t.PortablePath).Length
    Write-Host "Portable $($t.Label): $($t.PortablePath) ($([math]::Round($fileSize / 1MB, 2)) MB)" -ForegroundColor Green
}

# ─── STEP 2: HUGGINGFACE UPLOAD ────────────────────
if (-not $SkipHF) {
    Print-Step "PASSO 2/4: Upload para HuggingFace"

    if (-not $HF_TOKEN -and -not $DryRun) {
        throw "HF_TOKEN nao definido. Crie um arquivo build.properties na raiz (veja build.properties.example) ou defina a variavel de ambiente HF_TOKEN."
    }

    $env:PYTHONIOENCODING = "utf-8"
    foreach ($t in $TARGETS) {
        $hfRemotePath = "$HF_FOLDER/$($t.PortableName)"
        Write-Host "Repositorio: $HF_REPO ($HF_REPO_TYPE) <- $hfRemotePath" -ForegroundColor Yellow
        if ($DryRun) {
            Write-Host "  DRY-RUN: nao enviado" -ForegroundColor Yellow
            continue
        }

        $savedEAP = $ErrorActionPreference
        $ErrorActionPreference = "SilentlyContinue"
        try {
            $pythonCmd = Get-Command python -ErrorAction SilentlyContinue
            if ($pythonCmd) {
                & python -c "try:`n    import truststore; truststore.inject_into_ssl()`nexcept Exception:`n    pass`nfrom huggingface_hub.cli.hf import main; main()" upload $HF_REPO "$($t.PortablePath)" $hfRemotePath `
                    --repo-type $HF_REPO_TYPE --token $HF_TOKEN --commit-message "v$VERSION ($($t.Label))"
            } else {
                & hf upload $HF_REPO "$($t.PortablePath)" $hfRemotePath `
                    --repo-type $HF_REPO_TYPE --token $HF_TOKEN --commit-message "v$VERSION ($($t.Label))"
            }
        } finally {
            $ErrorActionPreference = $savedEAP
        }

        if ($LASTEXITCODE -ne 0) {
            throw "Upload para HuggingFace ($($t.Label)) falhou com exit code $LASTEXITCODE"
        }
        Write-Host "  OK: https://huggingface.co/datasets/$HF_REPO/blob/main/$hfRemotePath" -ForegroundColor Green
    }
} else {
    Print-Step "PASSO 2/4: Upload para HuggingFace (SKIPPED)"
}

# Purga URLs no cache de borda do Cloudflare. Retorna $true se purgou.
function Purge-EdgeCache {
    param([string[]]$Urls)

    $cfToken = if ($env:CF_API_TOKEN) { $env:CF_API_TOKEN } elseif ($Script:CF_API_TOKEN) { $Script:CF_API_TOKEN } else { "" }
    $cfZone  = if ($env:CF_ZONE_ID) { $env:CF_ZONE_ID } elseif ($Script:CF_ZONE_ID) { $Script:CF_ZONE_ID } else { "" }

    if ([string]::IsNullOrWhiteSpace($cfToken) -or [string]::IsNullOrWhiteSpace($cfZone)) {
        Write-Host "Purga do cache: PULADA (defina CF_API_TOKEN e CF_ZONE_ID no build.properties para purga automatica)" -ForegroundColor Yellow
        return $false
    }

    Write-Host "Purgando cache de borda ($($Urls.Count) URL(s))..." -ForegroundColor Yellow
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    try {
        $purgeResp = Invoke-RestMethod -Method Post `
            -Uri "https://api.cloudflare.com/client/v4/zones/$cfZone/purge_cache" `
            -Headers @{ Authorization = "Bearer $cfToken" } `
            -ContentType 'application/json' `
            -Body (@{ files = $Urls } | ConvertTo-Json) `
            -TimeoutSec 60
        if (-not $purgeResp.success) {
            Write-Host "Purga falhou: $($purgeResp.errors | ConvertTo-Json -Compress)" -ForegroundColor Yellow
            return $false
        }
        Write-Host "  OK: cache purgado" -ForegroundColor Green
        return $true
    } catch {
        Write-Host "  Aviso na purga do cache: $($_.Exception.Message)" -ForegroundColor Yellow
        return $false
    }
}

# ─── STEP 3: R2 UPLOAD (DISTRIBUICAO + ANUNCIO) ───
if (-not $SkipR2) {
    Print-Step "PASSO 3/4: Upload para R2 (distribuicao)"

    $cfg = $null
    # Try build.properties first, fall back to r2-config.json
    if ($Script:R2_ACCESS_KEY_ID -and $Script:R2_SECRET_ACCESS_KEY -and $Script:R2_ENDPOINT -and $Script:R2_BUCKET) {
        $cfg = [PSCustomObject]@{
            accessKeyId     = $Script:R2_ACCESS_KEY_ID
            secretAccessKey = $Script:R2_SECRET_ACCESS_KEY
            endpoint        = $Script:R2_ENDPOINT
            bucket          = $Script:R2_BUCKET
            publicBaseUrl   = if ($Script:R2_PUBLIC_URL) { $Script:R2_PUBLIC_URL } else { $DEFAULT_PUBLIC_BASE }
        }
    } elseif (Test-Path -LiteralPath $R2_CONFIG) {
        $cfg = Get-Content -LiteralPath $R2_CONFIG -Raw -Encoding UTF8 | ConvertFrom-Json
        if (-not $cfg.publicBaseUrl) { $cfg.publicBaseUrl = $DEFAULT_PUBLIC_BASE }
    } elseif (-not $DryRun) {
        throw "Credenciais R2 nao encontradas. Defina R2_* no build.properties (veja build.properties.example) ou crie r2-config.json."
    }

    if (-not $DryRun) {
        foreach ($field in @('accessKeyId', 'secretAccessKey', 'endpoint', 'bucket')) {
            if (-not $cfg.$field) {
                throw "Config R2 faltando campo obrigatorio: $field"
            }
        }
        $rclone = Find-Rclone
    }
    $publicBase = if ($cfg -and $cfg.publicBaseUrl) { $cfg.publicBaseUrl.TrimEnd('/') } else { $DEFAULT_PUBLIC_BASE }

    if (-not $DryRun) {
        $destRoot = ":s3:$($cfg.bucket)"
        $destFolder = ":s3:$($cfg.bucket)/$HF_FOLDER"
        $s3Flags = @(
            "--s3-provider=Cloudflare",
            "--s3-endpoint=$($cfg.endpoint)",
            "--s3-no-check-bucket"
        )
        $txtHeaders = @(
            "--header-upload=Content-Type: text/plain; charset=utf-8",
            "--header-upload=Cache-Control: max-age=300"
        )
    }

    $builds = @{}
    $purgeUrls = @()
    foreach ($t in $TARGETS) {
        # Calcula hash SHA256 e tamanho
        $localSha256 = (Get-FileHash -LiteralPath $t.PortablePath -Algorithm SHA256).Hash.ToLower()
        $localSize = (Get-Item -LiteralPath $t.PortablePath).Length
        $builds[$t.Arch] = [PSCustomObject]@{
            Url          = "$publicBase/$HF_FOLDER/$($t.DistName)?v=$VERSION"
            Sha256       = $localSha256
            Size         = $localSize
            PortableName = $t.PortableName
        }
        $purgeUrls += "$publicBase/$HF_FOLDER/$($t.DistName)"
        $purgeUrls += "$publicBase/$($t.DistName)"

        Write-Host "$($t.Label): $($t.DistName) sha256=$localSha256 ($localSize bytes)" -ForegroundColor Yellow
        if ($DryRun) {
            Write-Host "  DRY-RUN: nao enviado" -ForegroundColor Yellow
            continue
        }

        # Gera o sidecar .sha256 no dist
        $shaFile = Join-Path $DIST_DIR "$($t.DistName).sha256"
        "$localSha256  $($t.DistName)" | Out-File -FilePath $shaFile -Encoding ascii -Force

        # Temp copy com o nome de distribuicao
        $tempDir = Join-Path $env:TEMP "godsend-upload"
        New-Item -ItemType Directory -Path $tempDir -Force | Out-Null
        $tempFile = Join-Path $tempDir $t.DistName
        Copy-Item -LiteralPath $t.PortablePath -Destination $tempFile -Force

        Write-Host "Enviando $($t.DistName) -> '$($cfg.bucket)/$HF_FOLDER' e raiz..." -ForegroundColor Yellow
        Invoke-R2Rclone $rclone $cfg copy $tempFile $destFolder @s3Flags --progress
        if ($LASTEXITCODE -ne 0) {
            Remove-Item -LiteralPath $tempFile -Force -ErrorAction SilentlyContinue
            throw "rclone copy ($($t.DistName)) falhou com exit code $LASTEXITCODE"
        }
        # Mantem copia na raiz: e o link curto que o suporte manda
        Invoke-R2Rclone $rclone $cfg copy $tempFile $destRoot @s3Flags

        # Envia sidecar .sha256
        Invoke-R2Rclone $rclone $cfg copyto $shaFile "$destFolder/$($t.DistName).sha256" @s3Flags @txtHeaders
        Invoke-R2Rclone $rclone $cfg copyto $shaFile "$destRoot/$($t.DistName).sha256" @s3Flags @txtHeaders

        # Verification do binario
        Write-Host "Verificando transferencia de $($t.DistName)..." -ForegroundColor Yellow
        $remoteEntries = Invoke-R2Rclone $rclone $cfg lsjson $destFolder @s3Flags | ConvertFrom-Json
        $remoteByName = @{}
        foreach ($e in $remoteEntries) {
            if (-not $e.IsDir) { $remoteByName[$e.Name] = $e.Size }
        }

        if (-not $remoteByName.ContainsKey($t.DistName)) {
            Remove-Item -LiteralPath $tempFile -Force -ErrorAction SilentlyContinue
            throw "VERIFICACAO FALHOU: $($t.DistName) nao encontrado no remoto."
        }
        $remoteSize = $remoteByName[$t.DistName]
        if ($remoteSize -ne $localSize) {
            Remove-Item -LiteralPath $tempFile -Force -ErrorAction SilentlyContinue
            throw "VERIFICACAO FALHOU: $($t.DistName) com tamanho diferente (local: $localSize bytes, remoto: $remoteSize bytes)"
        }
        Write-Host "  OK: $($t.DistName) ($localSize bytes)" -ForegroundColor Green

        Remove-Item -LiteralPath $tempFile -Force
    }

    # ─── STEP 4: ANUNCIO DA VERSAO (version.json) ──────
    Print-Step "PASSO 4/4: Anuncio da versao (version.json)"

    $versionJsonUrl = "$publicBase/$HF_FOLDER/version.json"
    $published = Get-PublishedManifest $versionJsonUrl
    $versionPayload = Merge-VersionManifest -Published $published -Builds $builds -Version $VERSION -HfRepo $HF_REPO -HfFolder $HF_FOLDER

    Write-Host "Conteudo do version.json:" -ForegroundColor Yellow
    Write-Host $versionPayload -ForegroundColor White
    Write-Host ""

    if ($DryRun) {
        Write-Host "DRY-RUN: version.json nao publicado" -ForegroundColor Yellow
    } else {
        $versionJsonFile = Join-Path $DIST_DIR "version.json"
        $versionPayload | Out-File -FilePath $versionJsonFile -Encoding ascii -Force

        $jsonHeaders = @(
            "--header-upload=Content-Type: application/json; charset=utf-8",
            "--header-upload=Cache-Control: max-age=300"
        )
        Invoke-R2Rclone $rclone $cfg copyto $versionJsonFile "$destFolder/version.json" @s3Flags @jsonHeaders
        Invoke-R2Rclone $rclone $cfg copyto $versionJsonFile "$destRoot/version.json" @s3Flags @jsonHeaders

        Write-Host "  OK: version.json publicado" -ForegroundColor Green

        # Purga do cache de borda
        $purgeUrls += $versionJsonUrl
        $purgeUrls += "$publicBase/version.json"
        if (Purge-EdgeCache $purgeUrls) {
            Start-Sleep -Seconds 3
        }

        # Verificacao do anuncio pela URL publica
        Write-Host "Verificando anuncio pela URL publica ($versionJsonUrl)..." -ForegroundColor Yellow
        $publicJson = Get-PublishedManifest $versionJsonUrl
        if ($publicJson) {
            if ($builds.ContainsKey("x64")) {
                if ($publicJson.version -ne $VERSION) {
                    Write-Host "AVISO: version.json publico ainda anuncia $($publicJson.version), esperado $VERSION (cache de borda)" -ForegroundColor Yellow
                } else {
                    Write-Host "  OK: app x64 vera a versao $($publicJson.version) (sha256 $($publicJson.sha256.Substring(0,8))...)" -ForegroundColor Green
                }
            }
            if ($builds.ContainsKey("ia32")) {
                if (-not $publicJson.ia32 -or $publicJson.ia32.version -ne $VERSION) {
                    Write-Host "AVISO: bloco ia32 do version.json publico ainda nao anuncia $VERSION (cache de borda)" -ForegroundColor Yellow
                } else {
                    Write-Host "  OK: app 32 bits vera a versao $($publicJson.ia32.version) (sha256 $($publicJson.ia32.sha256.Substring(0,8))...)" -ForegroundColor Green
                }
            }
        }
    }
} else {
    Print-Step "PASSO 3/4: Upload para R2 (SKIPPED)"
    Print-Step "PASSO 4/4: Anuncio da versao (SKIPPED)"
}

# ─── SUMMARY ────────────────────────────────────────
Print-Step "RESUMO" "Green"

Write-Host "Versao: $VERSION" -ForegroundColor Green
foreach ($t in $TARGETS) {
    Write-Host "Arquivo $($t.Label): $($t.PortableName)" -ForegroundColor Green
}
Write-Host ""

if (-not $SkipHF) {
    Write-Host "HuggingFace:" -ForegroundColor Cyan
    foreach ($t in $TARGETS) {
        Write-Host "  https://huggingface.co/datasets/$HF_REPO/blob/main/$HF_FOLDER/$($t.PortableName)" -ForegroundColor Cyan
    }
}

if (-not $SkipR2) {
    Write-Host "R2 (distribuicao):" -ForegroundColor Cyan
    foreach ($t in $TARGETS) {
        Write-Host "  $publicBase/$($t.DistName)  ($($t.Label))" -ForegroundColor Cyan
    }
    Write-Host "Anuncio da versao (lido pelo app):" -ForegroundColor Cyan
    Write-Host "  $publicBase/$HF_FOLDER/version.json" -ForegroundColor Cyan
}

Write-Host ""
if ($DryRun) {
    Write-Host "DRY-RUN concluido: nada foi enviado." -ForegroundColor Yellow
} else {
    Write-Host "Todos os passos concluidos com sucesso!" -ForegroundColor Green
    if ($releaseCommit) {
        Print-Step "POS-PUBLICACAO: tag, bugs e problemas conhecidos"
        Complete-Release -Root $PROJECT_ROOT -Version $VERSION -Commit $releaseCommit `
            -Pipeline (Join-Path $HOME ".claude\skills\pipeline-global\scripts\pipeline.py") `
            -Problems (Join-Path $HOME ".claude\skills\problemas-corrigidos\scripts\problemas_corrigidos.py")
    }
}
