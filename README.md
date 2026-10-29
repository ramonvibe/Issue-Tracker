# Motion

Issue tracker simples e em tempo real: um Kanban por projeto (A fazer → Fazendo → Concluído), com versões e métricas. A fonte da verdade é `spec.md`, e as regras do projeto estão em `constitution.md`.

## Rodar

```bash
docker compose up --build
```

Abra http://localhost:8080. No primeiro acesso, crie a conta de administrador. As migrações rodam quando o app inicia. Para rodar dentro do iframe do `hub.cds.com.br`, defina `BASE_URL=https://...`.

"Esqueci minha senha" manda o link por email e só aparece com SMTP configurado. O link usa `BASE_URL`:

```bash
SMTP_URL='smtps://usuario:senha@smtp.exemplo.com:465' MAIL_FROM='Motion <motion@exemplo.com>' docker compose up --build
```

Em `pnpm dev`, os emails não são enviados: aparecem no terminal do servidor (`MAIL_LOG=true`).

## Desenvolver

```bash
pnpm install
docker compose up -d db   # Postgres em 127.0.0.1:5434
pnpm dev                  # API em :8080 e Vite em :5173
```

| Comando | O quê |
| --- | --- |
| `pnpm lint` | Biome + `tsc` |
| `pnpm test` | Vitest: domínio e API contra Postgres real (banco `horizonte_test`) |
| `pnpm e2e` | Playwright contra o build de produção (banco `horizonte_e2e`) |
| `SCREENS=<pasta> pnpm e2e screens` | Salva capturas do board, do painel e das métricas (claro, escuro e mobile) |
| `pnpm db:generate` | Gera a migração SQL a partir de `src/server/schema.ts` |

Os testes levam o ID da regra (`R15`, `CA2`…) no nome, o que permite rastrear cada regra da spec até o teste que a cobre.

## Atalhos do board

| Tecla | Ação |
| --- | --- |
| `c` | foca o campo de nova task |
| `Esc` (com o campo vazio) | foca a última task criada |
| `j` `k` ou setas | navega entre as tasks |
| `h` `l` | move a task para a coluna anterior ou seguinte |
| `1` `2` `3` | move a task direto para uma coluna |
| `a` | atribui a task a mim |
| `#` | enterra a task |
| `Enter` | abre o painel da task |
| `m` | alterna entre Board e Métricas |
