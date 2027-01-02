// fallback.go — Pipeline to sequentially try multiple download providers with fallback.
package pipeline

import (
	"errors"
	"fmt"
	"path/filepath"
	"strings"

	"godsend/app"
	"godsend/infrastructure/telemetry"
	"godsend/models"
	cacheService "godsend/services/cache"
)

func isFAT32LimitError(err error) bool {
	if err == nil {
		return false
	}
	return errors.Is(err, ErrFAT32FileSizeLimit) ||
		errors.Is(err, ErrFAT32DirectoryLimit) ||
		strings.Contains(err.Error(), "excede o limite maximo de 4 GB") ||
		strings.Contains(err.Error(), "incompativel com pendrive FAT32")
}

// systemResourcesMessage is the queue text when Windows ran out of memory while
// the game was being prepared. It must survive FormatErrorForUser again
// (LogStatus) and the renderer's formatErrorForUser(area: "queue") unchanged
// ([[electron-main-servidor-local-cai-sozinho-e-o-app-nao-reinicia-nem-avisa_2026-12-30T15-40]]).
const systemResourcesMessage = "O computador ficou sem memória enquanto preparava o jogo. Feche outros programas abertos (navegador, jogos) e clique em tentar novamente; o download já concluído é reaproveitado."

// localStagingMessage is the queue text for an ErrLocalStaging halt. A full
// disk gets one Portuguese sentence naming the volume: the raw chain repeated
// the sentinel and ended in the OS text in English
// ([[pipeline-extracao-enche-o-disco-do-pc-no-meio-sem-conferir-espaco-antes]]).
// The raw error still goes to the log and telemetry.
func localStagingMessage(err error, tempDir string) string {
	var space *scratchSpaceError
	if errors.As(err, &space) {
		return fmt.Sprintf("Não há espaço no disco do PC (%s) para extrair o jogo: são necessários %.2f GB e há %.2f GB livres. Libere espaço e tente novamente; o download já concluído é reaproveitado.",
			space.Volume, float64(space.Need)/1073741824, float64(space.Free)/1073741824)
	}
	if isDiskFullError(err) {
		volume := filepath.VolumeName(tempDir)
		if volume == "" {
			volume = tempDir
		}
		return fmt.Sprintf("O disco do PC (%s) ficou sem espaço enquanto o jogo era preparado. Libere espaço e tente novamente; o download já concluído é reaproveitado.", volume)
	}
	if isSystemResourcesError(err) {
		return systemResourcesMessage
	}
	return "Falha no armazenamento de trabalho do PC, onde o jogo e baixado e montado antes de ir para o destino. Verifique espaco livre e permissoes no disco do aplicativo e tente novamente: " + err.Error()
}

func isDownloadTooSlowError(err error) bool {
	if err == nil {
		return false
	}
	return errors.Is(err, app.ErrDownloadTooSlow) ||
		strings.Contains(err.Error(), "muito lento")
}

func isDownloadStalledError(err error) bool {
	if err == nil {
		return false
	}
	return errors.Is(err, app.ErrDownloadStalled) ||
		strings.Contains(err.Error(), "estagnado") ||
		strings.Contains(err.Error(), "stall")
}

// isLocalStorageHalt reports whether the chain must stop instead of asking the
// next provider for the same gigabytes. Two distinct disks can trigger it: the
// destination device (ErrLocalDelivery) and the PC's own working volume
// (ErrLocalStaging). Neither is fixed by another source, and continuing only
// fills the failing disk again.
func isLocalStorageHalt(err error) bool {
	return errors.Is(err, ErrLocalDelivery) || errors.Is(err, ErrLocalStaging)
}

// isCatalogMissError reports whether err only means the provider does not carry
// this title (or this platform). That is the normal outcome of probing a source
// during fallback, not a defect, so it must not raise a telemetry report.
func isCatalogMissError(err error) bool {
	if err == nil {
		return false
	}
	return strings.Contains(err.Error(), "jogo nao encontrado no catalogo") ||
		strings.Contains(err.Error(), "nao suportada no HuggingFace")
}

// noSourceHasGameMessage is the queue text when every provider only reported
// that it does not have the title. It must survive FormatErrorForUser again
// (LogStatus) and the renderer's formatErrorForUser(area: "queue") unchanged.
// [[pipeline-jogo-nao-encontrado-em-nenhuma-fonte-mostra-mensagem-de-internet_2026-11-24T21-07]]
const noSourceHasGameMessage = "Este jogo não foi encontrado em nenhuma das fontes de download agora (nenhuma delas tem o arquivo disponível). Escolha outra versão do jogo na lista ou tente novamente mais tarde."

// isSourceUnavailableError reports whether err only says the provider has no
// usable copy of the title: catalog miss, IA search without a match (but not
// when every IA collection failed, which includes network failure) or a
// Minerva torrent without seeders. Used only for the user's message; telemetry
// keeps using isCatalogMissError.
func isSourceUnavailableError(err error) bool {
	if err == nil {
		return false
	}
	if isCatalogMissError(err) {
		return true
	}
	lower := strings.ToLower(err.Error())
	if strings.Contains(lower, "not found in internet archive") && !strings.Contains(lower, "coleção ia indisponível") {
		return true
	}
	return strings.Contains(lower, "minerva sem fontes ativas")
}

// fallbackUserMessage picks the queue text for a chain where every provider
// failed: the first error that is not mere unavailability explains the failure
// (the first reportable one may be "IA did not find it" while Minerva failed on
// the network); when all of them are unavailability, no source has the game.
// [[pipeline-jogo-nao-encontrado-em-nenhuma-fonte-mostra-mensagem-de-internet_2026-11-24T21-07]]
func fallbackUserMessage(errs []error) string {
	if len(errs) == 0 {
		return "Este jogo não pôde ser baixado em nenhuma das fontes disponíveis. Verifique sua internet e tente novamente mais tarde."
	}
	for _, err := range errs {
		if !isSourceUnavailableError(err) {
			return app.FormatErrorForUser(err.Error())
		}
	}
	return noSourceHasGameMessage
}

// appendIAAuthTelemetryLogs adds the recent non-secret IA auth events to the
// pipeline telemetry log slice whenever any provider failed with an archive.org
// / 401 / 403 error, so telemetry shows whether the initial shared-account
// login failed before the download even started.
func appendIAAuthTelemetryLogs(providerErrors, iaAuthEvents []string) []string {
	if len(iaAuthEvents) == 0 {
		return providerErrors
	}
	hasIAFailure := false
	for _, entry := range providerErrors {
		lower := strings.ToLower(entry)
		if strings.Contains(lower, "archive.org") || strings.Contains(lower, "http 401") || strings.Contains(lower, "http 403") {
			hasIAFailure = true
			break
		}
	}
	if !hasIAFailure {
		return providerErrors
	}
	logs := make([]string, 0, len(providerErrors)+len(iaAuthEvents))
	logs = append(logs, providerErrors...)
	for _, ev := range iaAuthEvents {
		logs = append(logs, "ia_auth: "+ev)
	}
	return logs
}

func appendIntegrityDiagTelemetryLogs(logs, integrityDiags []string) []string {
	if len(integrityDiags) == 0 {
		return logs
	}
	out := make([]string, 0, len(logs)+len(integrityDiags))
	out = append(out, logs...)
	for _, d := range integrityDiags {
		out = append(out, "integrity_diag: "+d)
	}
	return out
}

// ProcessGameWithFallback sequentially tries the given providers in priority order for the game download and installation.
func (s *Service) ProcessGameWithFallback(gameName, platform string, providers []string) {
	s.App.Logf("=== Fallback Pipeline: %s (%s) ===", gameName, platform)
	s.App.ClearIntegrityDiags(gameName)
	if failed := s.App.EnsureWorkingVolume(); failed != "" {
		s.App.Logf("[WARN] Working scratch volume %s was unavailable; reverted to %s for fallback pipeline of %s", failed, s.App.TempDir, gameName)
	}

	var providerErrors []string
	var slowProviders []string
	// Fica verdadeiro quando ao menos um provedor falhou por algo que nao seja
	// "o catalogo nao tem este jogo" — ou seja, quando ha defeito a reportar.
	reportable := false
	// O titulo do reporte e o que agrupa a triagem, e o ultimo erro e quase sempre o
	// ultimo provedor da cadeia (minerva) dizendo "jogo nao encontrado no
	// catalogo". Isso escondia a falha real de um provedor anterior — quatro
	// ocorrencias de extracao corrompida no HuggingFace foram arquivadas sob a
	// mensagem do minerva. Guarda-se o primeiro erro que nao e ausencia de
	// catalogo, que e o defeito de fato.
	var reportedProvider string
	var reportedErr error
	// Erros na ordem dos provedores, so para escolher a mensagem da fila.
	var attemptErrs []error

	recordError := func(provider string, err error) {
		if err == nil {
			return
		}
		attemptErrs = append(attemptErrs, err)
		providerErrors = append(providerErrors, fmt.Sprintf("%s: %v", provider, err))
		if isDownloadTooSlowError(err) {
			slowProviders = append(slowProviders, provider)
		}
		if !isCatalogMissError(err) {
			reportable = true
			if reportedErr == nil {
				reportedProvider = provider
				reportedErr = err
			}
		}
	}

	// Uma falha de armazenamento encerra a cadeia: nenhum outro provedor
	// resolve disco cheio ou destino indisponivel. O relato precisa sair daqui
	// porque este caminho retorna antes do telemetry.Report do fim da funcao —
	// era por isso que so restava a foto da tela do usuario, sem nenhum log.
	haltOnLocalStorageFailure := func(provider string, err error) {
		message := app.FormatErrorForUser(err.Error())
		if errors.Is(err, ErrLocalStaging) {
			// Download, extracao e conversao GOD rodam todas no disco do PC, e
			// nenhuma delas chegou ao destino: nada "concluiu" e o dispositivo
			// do usuario esta intacto. Em modo FTP nem existe dispositivo local
			// para culpar, e e por isso que ErrLocalStaging nao vem mais
			// embrulhado em ErrLocalDelivery — a mensagem seria falsa.
			message = localStagingMessage(err, s.App.TempDir)
			if reverted := s.App.EnsureWorkingVolume(); reverted != "" {
				s.App.Logf("[WARN] Working volume %s failed during job; reverted to default %s", reverted, s.App.TempDir)
				message += " (O armazenamento temporário mudou para a pasta padrão do aplicativo.)"
			}
		}
		s.App.Logf("LOCAL STORAGE HALT [%s/%s]: %v", gameName, provider, err)
		s.App.LogStatus(gameName, "Error", message)
		logs := append(append([]string{}, providerErrors...), fmt.Sprintf("%s: %v", provider, err))
		logs = appendIntegrityDiagTelemetryLogs(logs, s.App.TakeIntegrityDiags(gameName))
		telemetry.Report("pipeline", "fallback.go", "ProcessGameWithFallback",
			fmt.Sprintf("Falha de armazenamento local para %s (%s) em %s: %v", gameName, platform, provider, err),
			"", logs, false)
	}

	executeProvider := func(p string) error {
		p = strings.TrimSpace(strings.ToLower(p))
		switch p {
		case "huggingface":
			if platform != "xbox360" {
				s.App.Logf("FALLBACK: HuggingFace ignorado porque a plataforma é %s", platform)
				return fmt.Errorf("plataforma %s nao suportada no HuggingFace", platform)
			}
			entry, ok := cacheService.FindHuggingFaceEntry(s.App, gameName, platform)
			if !ok && !cacheService.HasHuggingFaceCatalog(s.App, platform) && s.HuggingFace != nil {
				s.App.Logf("FALLBACK: HuggingFace catalog empty in memory, building for %s...", platform)
				s.HuggingFace.Build(platform)
				entry, ok = cacheService.FindHuggingFaceEntry(s.App, gameName, platform)
			}
			if !ok {
				return fmt.Errorf("jogo nao encontrado no catalogo")
			}
			return s.ProcessHuggingFaceGameWithErr(gameName, entry.FileName)

		case "ia", "internet_archive", "internetarchive":
			if s.IA == nil {
				return fmt.Errorf("IA service not initialized")
			}
			s.App.LogStatus(gameName, "Processing", "Searching Internet Archive...")
			entry, err := s.IA.FindEntry(gameName, platform)
			if err != nil {
				s.App.Logf("ERROR [%s]: IA search failed: %v", gameName, err)
				return fmt.Errorf("IA search failed: %w", err)
			}
			effPlatform := platform
			if entryPlatform := s.IA.PlatformForEntry(entry); entryPlatform != "" {
				effPlatform = entryPlatform
			}
			if effPlatform == "games" {
				return s.processGenericEntryWithErr(gameName, entry)
			} else if isDigitalPlatform(effPlatform) {
				return s.processDigitalEntryWithErr(gameName, effPlatform, entry)
			}
			return s.processGameEntryWithErr(gameName, effPlatform, entry)

		case "minerva":
			var entry models.MinervaEntry
			var ok bool
			if s.Minerva != nil {
				entry, ok = s.Minerva.FindEntry(gameName, platform)
			}
			if !ok {
				return fmt.Errorf("jogo nao encontrado no catalogo")
			}
			effPlatform := platform
			if entry.Platform != "" {
				effPlatform = entry.Platform
			}
			if effPlatform == "games" {
				return s.ProcessMinervaGenericGameWithErr(gameName, entry)
			} else if effPlatform == "digital" || effPlatform == "xbla" || effPlatform == "dlc" || effPlatform == "xblig" {
				return s.ProcessMinervaDigitalWithErr(gameName, entry, effPlatform)
			}
			return s.ProcessMinervaGameWithErr(gameName, entry, effPlatform)

		default:
			return fmt.Errorf("provedor desconhecido: %s", p)
		}
	}

	for i, p := range providers {
		if err := s.waitForLocalDestinationReady(gameName); err != nil {
			if errors.Is(err, app.ErrJobCancelled) {
				s.cleanupGameScratch(gameName)
				return
			}
			haltOnLocalStorageFailure("local-destination", err)
			return
		}
		p = strings.TrimSpace(strings.ToLower(p))
		// So limpa ao TROCAR de provedor: o arquivo pela metade da fonte
		// anterior nao serve para a proxima. Na primeira tentativa ele pode ser
		// o download que esta sendo retomado — apagar aqui era o que fazia o
		// aplicativo reaberto recomecar a transferencia do zero.
		if i > 0 {
			s.cleanupGameScratch(gameName)
		}
		s.App.Logf("FALLBACK: Trying provider '%s' for game '%s'", p, gameName)

		err := executeProvider(p)
		if errors.Is(err, app.ErrJobCancelled) {
			s.cleanupGameScratch(gameName)
			return
		}
		if err == nil {
			s.cleanupCompletedLocalScratch(gameName)
			s.App.Logf("FALLBACK SUCCESS: %s for %s", p, gameName)
			return
		}
		if isFAT32LimitError(err) {
			s.App.Logf("FALLBACK WARNING: %s falhou por limite do FAT32 para %s (%v) — alternando para provedor ISO/GOD", p, gameName, err)
			recordError(p, err)
			continue
		}
		if isLocalStorageHalt(err) {
			haltOnLocalStorageFailure(p, err)
			return
		}
		if isDownloadTooSlowError(err) {
			s.App.Logf("FALLBACK WARNING: %s cancelado por velocidade baixa para %s — alternando provedor", p, gameName)
		} else if isDownloadStalledError(err) {
			s.App.Logf("FALLBACK WARNING: %s estagnado sem dados para %s (%v) — alternando provedor", p, gameName, err)
		} else {
			s.App.Logf("FALLBACK ERROR: %s falhou para %s: %v — alternando provedor", p, gameName, err)
		}
		recordError(p, err)
	}

	// Se todas as fontes falharam e ao menos uma delas foi por velocidade baixa,
	// retoma no melhor provedor que estava baixando, com monitoramento de velocidade desativado.
	if len(slowProviders) > 0 && !s.App.IsGameJobCancelled(gameName) {
		chosen := slowProviders[0]
		s.App.Logf("FALLBACK: Todas as fontes apresentaram velocidade baixa. Retomando download irrestrito em '%s'...", chosen)
		s.App.LogStatus(gameName, "Processing", fmt.Sprintf("Retomando download via %s...", chosen))
		s.App.SetSpeedCheckBypass(gameName, true)
		defer s.App.SetSpeedCheckBypass(gameName, false)

		s.cleanupGameScratch(gameName)
		retryErr := executeProvider(chosen)
		if errors.Is(retryErr, app.ErrJobCancelled) {
			s.cleanupGameScratch(gameName)
			return
		}
		if retryErr == nil {
			s.cleanupCompletedLocalScratch(gameName)
			s.App.Logf("FALLBACK SUCCESS (Unrestricted): %s for %s", chosen, gameName)
			return
		}
		if isLocalStorageHalt(retryErr) {
			haltOnLocalStorageFailure(chosen+" (retry)", retryErr)
			return
		}
		recordError(chosen+" (retry)", retryErr)
	}

	s.cleanupGameScratch(gameName)
	if len(providerErrors) > 0 {
		s.App.Logf("FALLBACK FAILED [%s]: %s", gameName, strings.Join(providerErrors, " | "))
	}
	userMsg := fallbackUserMessage(attemptErrs)
	s.App.LogStatus(gameName, "Error", userMsg)

	// Sem isto a causa real (ex.: "GOD convert failed: ...") existe apenas no log
	// da maquina do usuario: a telemetria so tinha pontos de captura para panico
	// e falha de boot, e este caminho e um `error` tratado, que nunca vira panico.
	// providerErrors vai como `logs` porque a mensagem da fila e truncada e cada
	// entrada carrega o erro integral de um provedor.
	if reportable {
		logs := appendIAAuthTelemetryLogs(providerErrors, s.App.IAAuthRecentEvents())
		logs = appendIntegrityDiagTelemetryLogs(logs, s.App.TakeIntegrityDiags(gameName))
		telemetry.Report("pipeline", "fallback.go", "ProcessGameWithFallback",
			fmt.Sprintf("Download falhou em todas as fontes para %s (%s): %s: %v", gameName, platform, reportedProvider, reportedErr),
			"", logs, false)
	} else {
		s.App.ClearIntegrityDiags(gameName)
	}
}
