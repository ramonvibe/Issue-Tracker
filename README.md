<p align="center">
  <img src="motion-logo-idea.png" alt="Motion" width="96">
</p>

<h1 align="center">Motion</h1>

<p align="center">
  Issue tracker simples e em tempo real.<br>
  Crie a task, atribua, entregue, com o mínimo de cliques.
</p>

<p align="center">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white">
  <img alt="React" src="https://img.shields.io/badge/React-20232A?logo=react&logoColor=61DAFB">
  <img alt="Hono" src="https://img.shields.io/badge/Hono-E36002?logo=hono&logoColor=white">
  <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white">
  <img alt="Docker" src="https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white">
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/board-dark.webp">
  <img src="docs/img/board-light.webp" alt="Board do Motion com as colunas A fazer, Fazendo e Concluído, tasks com tags, prioridade e responsável" width="100%">
</picture>

<p align="center"><i>EN: Real-time issue tracker for small teams. One Kanban per project, versions, cycle-time metrics and a single <code>docker compose up</code> to self-host. Fewest clicks wins.</i></p>

---

Um Kanban por projeto (A fazer → Fazendo → Concluído), com versões e métricas. Em caso de dúvida, vence a opção com menos cliques, menos campos e menos telas.

O projeto segue Spec-Driven Development: a fonte da verdade é [`spec.md`](spec.md) e as regras do projeto estão em [`constitution.md`](constitution.md). Cada teste leva o ID da regra que cobre.

## Recursos

- **Kanban em tempo real**: o que um muda, todos veem na hora.
- **Só o título é obrigatório**: o resto é opcional.
- **Teclado primeiro**: `c` cria, `h`/`l` move, `a` atribui a mim ([lista completa](#atalhos-do-board)).
- **Versões**: marcos de entrega; ao fechar, as tasks concluídas ficam registradas nela.
- **Métricas**: WIP, lead time e cycle time (mediana e p85) e throughput semanal, calculados a partir das transições.
- **Cemitério**: tasks abandonadas são arquivadas antes de excluídas.
- **Tags, visão "Todas" e "Minhas", tema claro e escuro, foto de perfil.**
- **Reset de senha por email** e embutível em iframe (HTTPS).

## Stack

React 19 + Vite + TanStack Router/Query + Tailwind · Hono (Node) · PostgreSQL + Drizzle · Vitest + Playwright · Caddy em produção.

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

## Produção (servidor novo)

Servidor Linux vazio (Ubuntu ou Debian) e um domínio. O HTTPS é obrigatório: dentro do iframe do hub, o cookie de sessão só funciona com HTTPS. O Caddy (em `compose.prod.yaml`) pede e renova o certificado sozinho.

1. No DNS, crie um registro `A` do domínio (ex.: `motion.cds.com.br`) apontando para o IP do servidor.
2. No servidor, instale o Docker e libere as portas (libere o SSH **antes** de ligar o firewall, ou você perde o acesso):

   ```bash
   curl -fsSL https://get.docker.com | sudo sh
   sudo ufw allow OpenSSH && sudo ufw allow 80/tcp && sudo ufw allow 443 && sudo ufw enable
   ```

3. Da sua máquina, envie o código:

   ```bash
   rsync -az --exclude node_modules --exclude dist --exclude .git --exclude test-results --exclude playwright-report --exclude .vitest --exclude .env \
     ~/code/Issue-Tracker/ usuario@IP-DO-SERVIDOR:~/motion/
   ```

4. No servidor, crie o `.env` e preencha `DOMAIN`, `POSTGRES_PASSWORD` (`openssl rand -hex 24`) e o SMTP:

   ```bash
   cd ~/motion && cp .env.example .env && nano .env
   ```

5. Suba e abra `https://<DOMAIN>` para criar o administrador:

   ```bash
   sudo docker compose up -d --build
   ```

Atualizar: repita o passo 3 e o `docker compose up -d --build`. Logs: `sudo docker compose logs -f app`. Backup do banco:

```bash
sudo docker compose exec db pg_dump -U horizonte horizonte > backup-$(date +%F).sql
```

## Importar do 1984

No 1984, gere o export (`make export`, cria `export-1984.json`). No Motion:

```bash
sudo docker compose exec -T app node src/server/import-1984.ts < export-1984.json
# fora do Docker: DATABASE_URL=... node src/server/import-1984.ts export-1984.json
```

- Pessoas são casadas pelo email. Quem falta é criado com senha aleatória: entra pelo "Esqueci minha senha" (ou o admin redefine). Usuários desativados no 1984 não ganham conta; o nome deles fica no histórico.
- Mantém número, título, descrição, responsável, prazo, datas de criação e atualização, e o histórico de colunas (para as métricas).
- Status: backlog e todo → A fazer, in_progress e review → Fazendo, done → Feito, canceled → arquivada. Prioridade urgent → alta. Tipo, labels e os status sem coluna (backlog, review, cancelada, urgente) viram tags.
- Releases publicadas ou canceladas viram versões fechadas; a última em planejamento vira a versão aberta.
- O resto (quem criou, início, estimativa, sprint, release, subtarefas, comentários, tempo registrado, commits, PRs e atividade) aparece na seção **Do 1984** do painel da task, somente leitura.
- Roda numa transação só (se falhar, nada entra) e pode ser repetido: projetos já importados são ignorados.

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
