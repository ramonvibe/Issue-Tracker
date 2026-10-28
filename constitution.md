# Constituição

Regras que valem para todo o projeto. Mudar algo aqui exige decisão explícita do time num checkpoint.

## 1. Princípios

1. **A spec é a fonte da verdade.** O comportamento muda primeiro em `spec.md` e só depois no código. Código sem regra na spec é desvio, e desvio tem que ser reportado.
2. **Menos cliques, menos campos, menos telas.** É o critério de desempate de qualquer decisão de design. Se duas soluções resolvem o problema, fica a que pede menos interações.
3. **Simples e previsível.** Não tem IA, não tem configuração e não tem "modo avançado". O mesmo gesto sempre produz o mesmo resultado.
4. **Rápido de verdade.** A interface responde antes do servidor (UI otimista) e corrige se o servidor recusar.
5. **Tempo real por padrão.** O que uma pessoa faz aparece para as outras sem recarregar a página.

## 2. Stack

| Camada | Escolha | Motivo |
| --- | --- | --- |
| Front | React 19 + Vite + Tailwind 4, TanStack Query, dnd-kit | Já validado no Issue-Tracker-Plus; UI otimista pronta |
| Estilo 3D | three.js, carregado com `import()` dinâmico | Nunca entra no caminho crítico do board |
| API | Hono em Node 24 (TypeScript direto, sem build do backend) | Leve; o cliente RPC é tipado pelo servidor |
| Tempo real | Server-Sent Events por projeto | Unidirecional basta; não precisa de lib |
| Banco | PostgreSQL 18 + Drizzle | Invariantes viram constraints (versão atual única, status ⇔ versão) |
| Qualidade | Biome + `tsc`, Vitest contra Postgres real, Playwright | Testa contra o banco de verdade, sem mock |
| Entrega | Docker Compose (app + db) | Sobe com um comando |

Não entram dependências novas sem justificativa no relatório do bolt.

### Iframe

O app roda dentro de um iframe em `https://hub.cds.com.br`. Com `BASE_URL` em HTTPS, o cookie de sessão usa `SameSite=None; Secure; Partitioned`, e a CSP libera `frame-ancestors 'self' https://hub.cds.com.br`.

### Orçamentos de desempenho

- Board interativo em menos de 1 s (local, cache vazio).
- JS inicial do board até 200 KB gzip, sem contar o three.js.
- Resposta visual a criar ou mover uma task em menos de 100 ms (otimista).
- Propagação para outro cliente em menos de 1 s.
- Board com 500 tasks sem travar ao arrastar.

### three.js

- Só como camada de estilo. Nenhuma informação existe apenas no 3D.
- Usado em efeitos pontuais (vórtice ao concluir, profundidade ao arrastar), não como fundo permanente.
- A logo animada do carregamento é SVG, para aparecer antes de qualquer JS pesado.
- Carregado sob demanda. Se não houver WebGL, a página continua funcionando, só sem o efeito.
- Com `prefers-reduced-motion`, a animação para.
- Até 30 fps, pausando com a aba oculta.

## 3. Trabalho em bolts

- Cada bolt entrega uma fatia vertical (banco, API, UI e testes) funcional e demonstrável.
- Um bolt por vez. Ao fim de cada um, paramos e reportamos três coisas: **o que foi entregue**, **como testar** e **os desvios da spec**.
- O relatório separa o que foi **comprovado no código**, o que foi **testado automaticamente** e o que **não foi testado** no ambiente real.
- Se um bolt ficar grande, ele é dividido. Bolt não acumula trabalho "para depois".

## 4. Testes

- Toda regra de negócio `R-xx` da spec tem pelo menos um teste automatizado, com o ID no nome do teste (ex.: `test("R13 entrar em Concluído carimba a versão atual", …)`).
- Versionamento e métricas são testados como regras de domínio puras (funções sem I/O, com fixtures de transições e timestamps) **e** pela API contra o Postgres.
- Cada critério de aceite `CA-xx` tem um teste e2e no Playwright com o ID no nome.
- Tempo nos testes é injetado (`now` como parâmetro), nunca lido do relógio dentro da regra.

## 5. Definition of Done

Um bolt está pronto quando:

1. `pnpm lint` passa limpo (Biome + `tsc`).
2. `pnpm test` e `pnpm e2e` passam.
3. Os critérios de aceite do bolt foram verificados e listados no relatório.
4. `spec.md` reflete o que foi construído, e os desvios estão registrados.

## 6. Reaproveitamento do Issue-Tracker-Plus

O projeto novo começa do zero, mas podemos copiar peças que já funcionam e adaptá-las:

- Auth com sessão em cookie e PBKDF2 (`src/server/auth.ts`).
- Infra de teste com banco recriado a cada execução (`src/server/test/*`, `vitest.config.ts`).
- Navegação e atalhos do board, cache otimista, `CaptureInput` e drag (`src/web/board.tsx`, `board-cache.ts`, `issues.ts`).
- Padrão de carregamento do three.js (`src/web/flow-scene.ts`, `flow-background.tsx`): import dinâmico, 30 fps, pausa com aba oculta.
- Tokens de cor claro/escuro (`src/web/styles.css`).

Não copiamos: critérios de aceite, coluna Revisão, limites de WIP, exportação de contexto para agentes, tokens de API, GitHub.

## 7. Estilo de código

- Biome com `lineWidth` 110, sem ponto e vírgula.
- Comentário só para explicar o porquê.
- Atalho conhecido no código leva o comentário `shortcut: <limite>, <quando evoluir>`.
- Mensagens de interface em português.
