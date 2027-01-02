package pipeline

import (
	"errors"
	"os"
	"syscall"
	"testing"
)

// TestSystemResourcesErrorMatchesWindowsText le o texto que o proprio Windows
// devolve para 8, 14, 1450 e 1455 em en-US e pt-BR, do jeito que
// syscall.Errno.Error o pede (en-US, e sem ele o idioma do sistema: foi assim que
// o 1450 chegou em portugues no erro 18112). Um fragmento inventado passa nos
// testes de texto fixo; este pega a diferenca. Pula o idioma nao instalado.
// [[electron-main-servidor-local-cai-sozinho-e-o-app-nao-reinicia-nem-avisa_2026-12-30T15-40]]
func TestSystemResourcesErrorMatchesWindowsText(t *testing.T) {
	const flags = syscall.FORMAT_MESSAGE_FROM_SYSTEM | syscall.FORMAT_MESSAGE_ARGUMENT_ARRAY | syscall.FORMAT_MESSAGE_IGNORE_INSERTS
	checked := 0
	for _, lang := range []struct {
		name string
		id   uint32
	}{{"en-US", 0x0409}, {"pt-BR", 0x0416}} {
		for _, code := range []uint32{8, 14, 1450, 1455} {
			buf := make([]uint16, 300)
			n, err := syscall.FormatMessage(flags, 0, code, lang.id, buf, nil)
			if err != nil {
				t.Logf("%s sem texto para %d (idioma nao instalado?): %v", lang.name, code, err)
				continue
			}
			text := syscall.UTF16ToString(buf[:n])
			checked++
			wrapped := &os.PathError{Op: "write", Path: `C:\x\Data0039`, Err: errors.New(text)}
			if !isSystemResourcesError(wrapped) {
				t.Errorf("%s %d nao reconhecido: %q", lang.name, code, text)
			}
			if got := classifyLocalStorageFailure(nil, "convert-god", wrapped); !errors.Is(got, ErrLocalStaging) {
				t.Errorf("%s %d nao para a cadeia: %v", lang.name, code, got)
			}
		}
	}
	if checked == 0 {
		t.Skip("nenhum idioma en-US/pt-BR disponivel no FormatMessage")
	}
}
