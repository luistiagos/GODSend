<!-- gerado por `pipeline.py gerar` (pipeline-global): não edite, o gerador reescreve este arquivo -->
# release-xboxcompanion-exe-sem-assinatura-barrado-no-download-pelo_2026-10-06T17-49

Bug em `bloqueado/`. Doc: [release-xboxcompanion-exe-sem-assinatura-barrado-no-download-pelo_2026-10-06T17-49.md](release-xboxcompanion-exe-sem-assinatura-barrado-no-download-pelo_2026-10-06T17-49.md).

**0 tasks**: Depende do dono: a 2.12.150 publicada continua sem assinatura Authenticode porque nao ha certificado configurado; build-and-upload.ps1::Invoke-AuthenticodeSign ja assina backend e portatil quando SIGNING_CERT_PATH/SIGNING_CERT_PASSWORD estao no build.properties - destrava contratando o certificado de assinatura de codigo e configurando-o antes da proxima publicacao..

Fecha por: dono.
