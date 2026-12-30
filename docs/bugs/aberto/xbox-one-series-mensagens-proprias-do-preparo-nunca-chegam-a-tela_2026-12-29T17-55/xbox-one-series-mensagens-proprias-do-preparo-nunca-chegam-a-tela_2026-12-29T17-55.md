---
fecha_por: dono
---
# Bug: as mensagens próprias do preparo para Xbox One/Series nunca chegam à tela; o cliente lê sempre "feche as pastas"

- **Detectado em:** 2026-12-29 (ao corrigir [[xbox-one-series-preparo-para-quando-o-windows-nao-devolve-a-particao-da-letra_2026-12-29T17-20]])
- **Origem:** `src/electron-app/infrastructure/userFriendlyError.ts::formatErrorForUser` com os erros de `ntfsXboxFormat.ts`
- **Errors (serviço):** 17165 (2026-12-17) é um caso deste fluxo: "A unidade D: mudou antes do preparo"
- **Classe:** ux
- **Severidade:** P3. O preparo para pelo motivo certo, mas a orientação na tela é errada
- **Complexidade:** baixa (texto)
- **Versões:** 2.12.169 (medido) e anteriores com o mesmo código

## Sintoma

O script para com um texto que diz o que fazer, por exemplo "O dispositivo em E: está em exFAT, e não em NTFS. Marque 'Formatar e preparar do zero'". A tela mostra:

> Não foi possível concluir a verificação do seu pendrive ou HD (E:). Feche todas as pastas abertas dele, desconecte e conecte em outra porta USB e tente novamente.

## Causa raiz

O `catch` do script grava `$_ | Out-String`, que junta `CategoryInfo` e `FullyQualifiedErrorId` ao texto. `hasTechnicalErrorLeak` reconhece essas palavras e
`formatErrorForUser` troca a mensagem inteira pelo texto geral de `drive-maintenance`.

Segundo efeito: o padrão `/530/` (senha de FTP) casa com o nome do arquivo temporário (`godsend_xenia_ntfs_<milissegundos>.ps1`), que aparece no erro. Quando o número
contém 530, a tela diz "O Xbox 360 recusou o usuário ou a senha da conexão".

## Medição (2026-12-29)

As 15 mensagens `throw` de `ntfsXboxFormat.ts`, lançadas no PowerShell 5.1 e passadas por `formatErrorForUser` com `{ area: "drive-maintenance", driveRoot: "E:\\" }`:
**15 de 15** viram o texto geral. Com `..._1798530892798.ps1` no erro, sai o texto da senha do Xbox 360.

## Tarefas propostas

1. Traduzir no `userFriendlyError.ts` os casos que o cliente pode resolver: dispositivo trocado, fora de NTFS, mais de uma partição ou somente leitura, sem letra
   depois de formatar, disco escolhido como "sem letra" que está montado, falha de permissão. Não mostrar o texto do script como está: alguns trazem GUID, número de disco e "icacls". Teste com o texto real de cada um.
2. Não deixar `/530/` casar dentro de outro número. Teste com o nome de arquivo acima.

## Critérios para fechar

- [ ] Cada caso da tarefa 1 mostra a própria orientação
- [ ] Nenhum erro de preparo de disco fala em usuário ou senha do Xbox
