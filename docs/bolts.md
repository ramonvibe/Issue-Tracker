# Relatório dos bolts (2026-10-28)

Todos os bolts da spec (0 a 5) foram entregues. Cada um tem o seu commit. Estado final:

- `pnpm lint`: limpo.
- `pnpm test`: 93 testes passando.
- `pnpm e2e`: 31 testes passando.
- Imagem Docker: build, `/healthz` e login testados.

## Entregue

| Bolt | Commit | Regras e critérios |
| --- | --- | --- |
| Elaboração | `docs: spec, constitution, brand…` | spec, constituição, marca, logo e loader |
| 0+1 Fundação e board | `feat: bolt 0+1…` | R1–R4, R10–R16, R22, R32 e o vórtice 3D |
| 2+3 Tempo real e pessoas | `feat: bolt 2+3…` | R5–R9, R31–R39; CA1, CA5, CA6, CA7, CA9, CA10 |
| 4+5 Versões e métricas | `feat: bolt 4+5…` | R13–R30 (fantasmas incluídos); CA2, CA3, CA4, CA8 |

## Como testar à mão

1. `docker compose up -d db && pnpm dev` e abra http://localhost:5173.
2. Crie o admin e depois um projeto (nome + Enter).
3. Clique em "Convidar". O link vai para a área de transferência; abra numa janela anônima e crie um segundo usuário.
4. Crie as tasks. No campo do topo, `Corrigir login @<handle>` + Enter, depois `Esc` e `3`: a task vai para Concluído e o vórtice toca.
5. Feche a versão: "Fechar versão" e Enter. O Concluído fica vazio, e o seletor mostra as versões e "Todas".
6. Gere um fantasma: na v1, foque uma task e tecle `2`.
7. Teste o tempo real abrindo o mesmo board em duas janelas.
8. Teste o Cemitério: `#` numa task, depois "Desfazer", depois o botão Cemitério.
9. Abra as métricas com `m` (com o foco fora do campo) ou pela aba.

## Desvios da spec (aceitos e registrados em spec.md §10, ou listados aqui)

- O contador do Concluído conta só as tasks vivas, não os fantasmas.
- "Fechar versão" fica habilitado quando o filtro mostra uma versão fechada. O board não sabe se a atual está vazia; se estiver, o servidor responde com o erro do R21.
- O atalho `m` não funciona enquanto o campo de nova task tem foco, e ele recebe foco ao abrir o board. Por isso é preciso `Esc` ou um clique fora antes.
- O CA8 é coberto por fixture em código (`metrics.test.ts`) e por histórico semeado no e2e. O arquivo `spec-fixtures/metrics.json` não foi criado.
- Ressuscitar e "Desfazer" mandam a task para o topo da coluna, não para a posição antiga.

## Precisa de decisão de negócio

1. **Nome do produto.** Decidido: Motion (aparece no título, no cabeçalho, na entrada, no README e em `docs/brand.md`).
2. **Decisões [D] da spec §10.** Tasks enterradas ficam fora das métricas; excluir só existe no Cemitério; o convite vale 7 dias.
3. **`m` com o campo focado.** Manter o campo focado ao abrir o board (o CA1 depende disso) ou liberar os atalhos de uma letra?
4. **Contador do Concluído.** Deve incluir os fantasmas?

## Não verificado

- Rodar dentro do iframe em `https://hub.cds.com.br`. Os cookies `SameSite=None; Secure; Partitioned` e o `frame-ancestors` estão configurados, mas sem teste real.
- O CI no GitHub: o workflow existe e não foi executado.
- SSE atrás de proxy ou CDN: o heartbeat de 25 s não foi exercitado.
- Muitas versões no seletor, e métricas com milhares de tasks: o histórico é carregado inteiro por requisição, marcado com `shortcut:`.
