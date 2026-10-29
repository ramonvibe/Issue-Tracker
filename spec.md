# Spec: Motion

Versão 0.2 (2026-10-28). Respostas da seção 9 incorporadas. Decisões tomadas sem validação estão marcadas com **[D]** e listadas na seção 10.

## 1. Intenção

Uma pessoa entra, cria uma task, atribui a alguém, e a task é feita e entregue, tudo com o mínimo de passos. Em caso de dúvida, vence a opção com menos cliques, menos campos e menos telas.

## 2. Glossário

| Termo | Significado |
| --- | --- |
| Projeto | Agrupa tasks, versões e um Kanban. |
| Coluna | Estado da task: `todo` (A fazer), `doing` (Fazendo), `done` (Concluído). Fixas. |
| Task | Unidade de trabalho. Só o título é obrigatório. |
| Versão | Marco de entrega do projeto (ex.: `v1.3`). Pode estar aberta ou fechada. |
| Versão atual | A única versão aberta do projeto. |
| Transição | Registro imutável de uma mudança de coluna, com timestamp. |
| Fantasma | Marca que fica numa versão fechada quando uma task concluída nela é reaberta. |
| Cemitério | Lugar das tasks arquivadas (abandonadas, mas ainda não excluídas). |
| Interação | Uma ação do usuário: clique, arrasto, tecla de atalho ou digitar texto + Enter (conta como 1). |

## 3. Modelo de dados

```
users            id, name, handle, email, password_hash, role(admin|member), created_at
sessions         token_hash, user_id, expires_at
projects         id, name, next_task_number, ghosts_in_metrics, created_at
versions         id, project_id, name, opened_at, closed_at
tasks            id, project_id, number, title, description, priority, due_date,
                 assignee_id, tags, status, position, version_id, archived_at, created_at, updated_at
task_transitions id, task_id, from_status, to_status, actor_id, at
task_ghosts      id, task_id, version_id, completed_at, revived_at
invites          token_hash, created_by, expires_at, used_at
```

Invariantes, garantidas pelo banco:

- `users.handle` é único (sem diferenciar maiúsculas), com formato `[a-z0-9._-]{2,30}`. No cadastro, vem do primeiro nome e pode ser editado.
- `projects.name` tem de 1 a 80 caracteres. Não existe chave nem prefixo: as tasks aparecem como `#12`.
- `versions`: cada projeto tem **exatamente uma** versão com `closed_at IS NULL` (índice único parcial em `project_id`). `(project_id, name)` é único.
- `tasks.number` é sequencial dentro do projeto e nunca é reaproveitado.
- `tasks.title` tem de 1 a 240 caracteres depois do trim.
- `tasks.status = 'done'` ⇔ `tasks.version_id IS NOT NULL` (CHECK).
- `tasks.priority` é `NULL`, `low`, `medium` ou `high`.
- `tasks.due_date` guarda só a data, sem hora.
- `tasks.tags` é uma lista de textos minúsculos, sem repetição, cada um no formato `[a-z][a-z0-9_-]{0,29}`.
- `tasks.position` usa fractional indexing com collation `"C"`, igual ao Issue-Tracker-Plus.
- `projects.ghosts_in_metrics` começa `true`.
- `task_ghosts` só recebe inserções; `version_id` aponta sempre para uma versão fechada.
- `task_transitions` só recebe inserções. Na criação, `from_status` é `NULL`. Os índices são `(task_id, at)` e `(to_status, at)`.

## 4. Regras de negócio

### Criação

- **R1** O campo rápido no topo do board cria a task ao receber título + Enter. O título é validado (1 a 240 caracteres) **depois** de removidas as menções.
- **R2** Uma task nova nasce em `todo`, no topo da coluna, e gera a transição `NULL → todo` com `at = created_at`.
- **R3** O número da task é o próximo do projeto. Duas criações ao mesmo tempo nunca recebem o mesmo número (lock na linha do projeto).
- **R4** Depois de criar, o campo fica focado e vazio, pronto para a próxima task. Com o campo vazio, Esc move o foco para a última task criada (ou, se não houver, para a primeira de A fazer). Com texto, Esc limpa o campo.

### Atribuição

- **R5** Uma task tem no máximo um responsável, e pode não ter nenhum.
- **R6** Menção inline: um token `@handle` no início do título ou depois de um espaço, que corresponda a um usuário existente (sem diferenciar maiúsculas), atribui a task a esse usuário e sai do título. Se houver várias menções válidas, vale a última, e todas saem do título. Uma menção sem usuário correspondente fica no título como texto, sem erro.
- **R7** Ao digitar `@` no campo rápido, aparece um autocomplete de pessoas. Tab ou Enter completa. Exceção: se o texto digitado já é o handle inteiro, Enter cria a task (senão o CA1 precisaria de dois Enters).
- **R8** Avatar no card: se a task não tem responsável, 1 clique no avatar vazio atribui a task a quem clicou. Se já tem, o clique abre a lista de pessoas, com "Ninguém" no fim.

### Campos opcionais

- **R9** Descrição, prioridade e prazo não aparecem no card nem no painel enquanto estão vazios. No painel, botões "+ Descrição", "+ Prioridade" e "+ Prazo" revelam cada campo. No card, só aparecem como chips quando estão preenchidos.

### Movimento

- **R10** Qualquer coluna pode ir para qualquer outra, inclusive A fazer → Concluído. Não há workflow obrigatório.
- **R11** A task muda de coluna por arrasto (a posição é a do drop) ou por atalho com o card focado: `h`/`l` para a coluna anterior/seguinte, ou `1`/`2`/`3` direto para uma coluna. Pelo atalho, a task entra no topo da coluna. `j`/`k` e as setas navegam entre os cards, Enter abre o painel e `c` foca o campo rápido.
- **R12** Toda mudança de coluna grava uma transição `(from, to, actor, at = now())` na mesma transação. Reordenar dentro da mesma coluna não grava transição.

### Versionamento

- **R13** Todo projeto nasce com a versão `v1` aberta.
- **R14** Sempre existe exatamente uma versão atual por projeto (invariante do banco).
- **R15** Quando a task entra em `done`, vinda de qualquer coluna, recebe `version_id = versão atual` na mesma transação, sem nenhum passo do usuário.
- **R16** Quando uma task da versão atual sai de `done`, ela perde a versão (`version_id = NULL`). Se voltar para `done`, recebe a versão atual daquele momento.
- **R17** Uma task concluída numa versão já fechada pode ser reaberta (sair de `done`). Na mesma transação: grava um fantasma `(task, versão antiga, completed_at = última entrada em done, revived_at = now())` e a task perde a versão. A versão fechada continua mostrando a task, como fantasma: ícone de fantasma, somente leitura, e o clique abre a task real.
- **R17a** Uma task que tem fantasma mostra, no card e no painel, "já concluída em v1" (todas as versões dos fantasmas dela), só como histórico.
- **R17b** Fantasmas entram nas métricas como conclusões da versão deles enquanto `ghosts_in_metrics` for `true`. A opção "Remover fantasmas das métricas" fica nas configurações do projeto.
- **R18** Por padrão, a coluna Concluído mostra só as tasks da versão atual. O seletor no cabeçalho da coluna oferece: versão atual, cada versão fechada (da mais recente para a mais antiga) e "Todas". Fantasmas aparecem no filtro da versão deles e em "Todas". O filtro só muda a visualização: fica na URL (`?v=<id>|all`) e não altera dados. O contador da coluna segue o filtro.
- **R19** "Fechar versão" abre um popover com o próximo nome pré-preenchido. Enter confirma. Numa única transação: `closed_at = now()` na versão atual e criação da próxima. As tasks em `todo` e `doing` não mudam. O filtro do Concluído volta para a nova versão atual. Uma versão fechada não pode ser reaberta.
- **R20** O nome sugerido incrementa o último número do nome atual: `v1 → v2`, `v1.3 → v1.4`, `2026.09 → 2026.10`. Se o nome não tiver número, acrescenta `.1`. O nome pode ser editado no popover, mas não pode repetir o de outra versão do projeto.
- **R20a** A versão atual pode ser renomeada (mesma regra de nome único). Versões fechadas não podem.
- **R21** Não é possível fechar uma versão sem nenhuma task concluída.
- **R22** Concorrência: fechar a versão e concluir uma task trancam a linha do projeto. Assim, a task concluída fica na versão que estava aberta no instante em que a transação dela foi confirmada, e dois fechamentos simultâneos geram um só.

### Métricas

As métricas são calculadas a partir de `task_transitions` e `task_ghosts`, por uma função pura `metrics(transitions, tasks, ghosts, filtros, now)`. Tasks arquivadas ficam fora de todas as métricas **[D]**. Para cada task:

- `created` é o `at` da transição de criação.
- `finished` é o `at` da **última** entrada em `done`, e só existe se a task está em `done` agora.

Uma **conclusão** é uma task em `done` (com `finished` e a versão dela) ou um fantasma (com `completed_at` e a versão dele), este último só quando `ghosts_in_metrics` é `true`. Lead time, cycle time, throughput e concluídas por versão contam conclusões. Num fantasma, `finished = completed_at`, e `started` só vale se for anterior a ele.

Regras:

- **R23** Lead time = `finished − created`.
- **R24** Cycle time = tempo útil em Fazendo: a soma dos períodos em que a task esteve em Fazendo até `finished`, contando só segunda a sexta, das 8h30 às 18h (`America/Sao_Paulo`). O relógio começa quando a task entra em Fazendo e pausa sempre que ela sai. Feriados não são descontados **[D]**. Uma task que nunca passou por Fazendo fica fora do cycle time, mas entra no lead time.
- **R25** Lead time e cycle time são mostrados como mediana (média dos dois valores do meio quando a amostra é par) e p85 (nearest-rank), que aparece como "85% em até X". O lead time é tempo corrido: `45min`, `3h 20min`, `2d 12h` (dia de 24 h). O cycle time é tempo útil, sempre em horas e minutos (`19h 30min`), nunca em dias.
- **R26** Throughput = número de tasks com `finished` em cada semana ISO, no fuso `America/Sao_Paulo`, nas últimas 12 semanas.
- **R27** WIP atual = número de tasks em `doing` agora. O filtro de versão não se aplica ao WIP (task em andamento não tem versão), e a tela diz isso.
- **R28** Concluídas por versão = contagem de tasks em `done` agrupadas por versão, em ordem de abertura.
- **R29** Filtros: versão (padrão: a atual; também cada versão e "Todas") e pessoa (padrão: todas; também cada pessoa e "Sem responsável"). O filtro de pessoa usa o responsável **atual** da task. Os filtros ficam na URL.
- **R30** Uma métrica sem dados aparece como "—", nunca como 0.

### Tempo real

- **R31** Criar, mover, reordenar, atribuir, editar e fechar versão publicam um evento SSE no canal do projeto. Os outros clientes abertos no board ou nas métricas aplicam o evento em menos de 1 s, sem recarregar.
- **R32** Quem fez a ação vê o resultado na hora (otimista). Se o servidor recusar, a tela volta ao estado anterior e mostra um aviso.
- **R33** Se a conexão SSE cair, o cliente reconecta e busca o estado completo de novo. Em ações conflitantes, prevalece a última gravada.

### Pessoas e acesso

- **R34** O primeiro acesso cria a conta de administrador. As outras pessoas entram por um link de convite gerado pelo admin, e definem nome e senha ao entrar. O link vale 7 dias e serve uma vez **[D]**. Link inválido, usado ou vencido responde 410 com uma mensagem única.
- **R35** Todo usuário logado vê e edita todos os projetos. Não há permissão por projeto.

### Cemitério e exclusão

- **R36** "Enterrar" (no painel, ou tecla `#` no card focado) arquiva a task: some do board e das métricas e vai para o Cemitério, sem confirmação, com "Desfazer" no aviso. Coluna e versão continuam como estavam **[D]**.
- **R37** O Cemitério (gaveta aberta pelo cabeçalho do board, com contador) lista as tasks arquivadas, da mais recente para a mais antiga. Cada uma tem "Ressuscitar" (volta para o topo da coluna em que estava; "Desfazer" faz o mesmo) e "Excluir".
- **R38** "Excluir" pede confirmação e remove a task de vez, com transições e fantasmas. Só existe no Cemitério **[D]**.

### Configurações do projeto

- **R39** Um popover no cabeçalho do board (não uma tela) permite renomear o projeto e ligar ou desligar "Remover fantasmas das métricas".

### Tags

- **R40** Um token `#tag` no título (começando por letra, para `#12` continuar sendo referência de task) vira tag da task e sai do título, como a menção. Tags são guardadas em minúsculas e sem repetição. Ao digitar `#`, aparece um autocomplete com as tags já usadas no projeto.
- **R41** O card mostra as tags como chips. Clicar num chip filtra o board inteiro por aquela tag (`?tag=` na URL); um botão limpa o filtro. Um filtro de cada vez.
- **R42** No painel, as tags podem ser removidas (×) e adicionadas. Não existe tela de gerenciar tags: uma tag existe enquanto alguma task a usa.

### Visão geral (Todas e Minhas)

- **R43** O cabeçalho tem duas páginas além dos projetos: **Todas as tasks** (`/tasks`) e **Minhas tasks** (`/minhas`, só as atribuídas a mim). As duas listam as tasks não enterradas, agrupadas por projeto, com número, título, coluna, responsável e tags. Concluído entra só com as tasks da versão atual de cada projeto. Clicar numa task abre o painel dela no board do projeto.
- **R44** No topo das duas páginas fica o dashboard geral, com: WIP, concluídas nos últimos 30 dias, lead time e cycle time (medianas) e esforço total. Abaixo dele, o tempo por projeto, em ordem decrescente de esforço, com o esforço e a mediana do cycle time lado a lado. Por fim, o tempo por task: as 15 tasks com mais esforço. Em Minhas, tudo é filtrado para as minhas tasks.
- **R45** Esforço = tempo útil em Fazendo (mesma regra do R24), incluindo o período em curso de quem ainda está em Fazendo. O dashboard geral mostra o estado atual: ignora fantasmas e filtros de versão.

### Tema

- **R46** O botão no cabeçalho alterna entre claro e escuro. O padrão segue o sistema, e a escolha fica salva no navegador. As superfícies não têm vidro (testado e descartado em 2026-10-28). O cabeçalho não tem fundo próprio. Atrás de tudo há um fundo animado de espaço (decorativo, sem informação).

### Foto de perfil

- **R47** No menu do perfil (avatar do cabeçalho), cada pessoa adiciona, troca ou remove a própria foto: PNG, JPEG, GIF (animado inclusive) ou WebP, até 5 MB **[D]**. O tipo é conferido pelo conteúdo do arquivo, não pelo nome; outro formato (SVG inclusive) responde 422, e acima do limite, 413. A foto aparece em todo lugar onde o avatar da pessoa aparece: cards, painel, listas, autocomplete e cabeçalho. Sem foto, ficam as iniciais. As outras pessoas veem a foto nova em até 1 minuto ou ao recarregar **[D]**.

### Redefinir senha

- **R48** Na tela de entrada, "Esqueci minha senha" pede o email e manda um link para criar uma nova senha. O link vale 1 hora e serve uma vez. Ao salvar a nova senha, a pessoa já entra, todas as outras sessões dela são encerradas e os outros links pendentes dela deixam de valer. A resposta é a mesma exista ou não a conta, para não revelar quem tem cadastro. Cada email recebe no máximo 3 links por hora **[D]**. Link inválido, usado ou vencido responde 410. O envio usa SMTP (`SMTP_URL`, `MAIL_FROM`); sem SMTP configurado, o link "Esqueci minha senha" não aparece.

## 5. Telas

São 4 telas mais 2 gavetas (task e Cemitério) e 1 popover de configurações. Não há tela de configurações.

0. **Carregamento.** A logo (buraco negro) anima enquanto o app carrega: as 6 pás giram para dentro do círculo, que cresce ao absorvê-las, e depois saem girando enquanto ele encolhe.
1. **Entrar.** Email e senha. No primeiro acesso, o formulário cria a conta de admin.
2. **Projetos.** Lista de projetos e um campo "Novo projeto": nome + Enter cria o projeto e abre o board.
3. **Board** (`/p/:id`)
   - Cabeçalho: nome do projeto, abas Board | Métricas, legenda de atalhos, Cemitério (contador), configurações e "Convidar" (só admin).
   - Efeitos 3D (three.js, carregado depois que o board fica interativo): ao chegar em Concluído, a task é "sugada" por um pequeno vórtice no estilo da logo. O card arrastado inclina em 3D. **[D]**
   - Campo rápido no topo, focado ao abrir: `Nova task… @pessoa para atribuir`.
   - Três colunas. Cada card mostra `#n`, título, avatar (contorno vazio quando não há responsável) e chips de prioridade e prazo, só quando preenchidos.
   - Cabeçalho do Concluído: seletor de versão e "Fechar versão".
4. **Painel da task** (gaveta lateral, `/p/:id/t/:n`): título editável, responsável, coluna, botões "+ campo" (R9) e histórico de transições com data e hora. Esc fecha.
5. **Métricas** (`/p/:id/metricas`): filtros de versão e pessoa, depois 5 blocos: WIP atual (número), lead time e cycle time (mediana e p85), throughput (barras por semana) e concluídas por versão (barras).

## 6. Critérios de aceite

- **CA1 (fluxo mínimo, ≤ 4 interações).** A partir do board aberto, com a Ana cadastrada:
  1. digitar `Corrigir login @ana` + Enter (1);
  2. Esc, que foca a task (2);
  3. `3`, que leva a task para Concluído (3).
  Resultado: task em Concluído, atribuída à Ana, com a versão atual. O mesmo fluxo por arrasto: (1) criar, (2) arrastar para Fazendo, (3) arrastar para Concluído.
- **CA2 (versão).** Dado o projeto em `v1` com 2 tasks concluídas, quando fecho a `v1`, então o Concluído aparece vazio, o seletor mostra `v2`, o filtro `v1` mostra as 2 tasks e "Todas" também mostra as 2.
- **CA3 (carimbo automático).** Ao arrastar uma task para Concluído, ela passa a mostrar a versão atual, sem nenhum diálogo.
- **CA4 (saída do Concluído).** Uma task da versão atual que volta para Fazendo perde a versão, sem fantasma. Uma task de `v1` (fechada) que volta para Fazendo deixa um fantasma em `v1`; com a `v2` concluída, o card mostra "já concluída em v1".
- **CA10 (cemitério).** Enterrar tira a task do board e das métricas; Ressuscitar devolve para a mesma coluna; Excluir (com confirmação) remove de vez.
- **CA5 (menção).** `Ajustar CSS @ANA @fulano` cria a task "Ajustar CSS @fulano" atribuída à Ana (se `fulano` não existir).
- **CA6 (avatar).** 1 clique no avatar vazio atribui a task a mim.
- **CA7 (tempo real).** Com dois navegadores no mesmo board, quando A cria e move uma task, B vê as duas mudanças em menos de 1 s, sem recarregar.
- **CA8 (métricas).** Dado o fixture de transições em `spec-fixtures/metrics.json` (criado no bolt de métricas), o dashboard mostra exatamente os valores esperados do fixture, para cada combinação de filtro versão × pessoa.
- **CA9 (campos escondidos).** Uma task criada só com título não mostra descrição, prioridade nem prazo, nem no card nem no painel, até alguém clicar em "+ campo".

## 7. Fora do escopo

Integrações com IA, sprints, campos customizáveis e workflows configuráveis. Também ficam de fora, para manter a simplicidade: comentários, labels, anexos, notificações e email, coluna de revisão, limites de WIP, critérios de aceite, API pública e tokens, e GitHub.

## 8. Sequência de bolts

| Bolt | Entrega | Demonstração |
| --- | --- | --- |
| 0. Fundação | Repositório, Compose, lint, test e e2e no CI; entrar/setup; projetos (nome + Enter); board vazio com 3 colunas; fundo three.js | Subir, criar admin, criar projeto, ver o board |
| 1. Board + criação rápida | Campo rápido, mover por arrasto e por atalho, reordenar, transições com timestamp, UI otimista (R1–R4, R10–R12, R32) | Criar e levar até Concluído sem mouse |
| 2. Tempo real | SSE por projeto e reconexão (R31, R33) | Dois navegadores sincronizados (CA7) |
| 3. Pessoas + atribuição | Convite, handle, `@menção` com autocomplete, avatar, painel com campos escondidos (R5–R9, R34, R35) | CA1, CA5, CA6, CA9 |
| 4. Versionamento | Versões, carimbo, congelamento, filtro do Concluído, fechar versão (R13–R22) | CA2, CA3, CA4 |
| 5. Métricas | Função pura + API + dashboard (R23–R30) | CA8 |

As transições são gravadas desde o bolt 1, então o bolt 5 não precisa de migração de dados. A coluna `version_id` entra no bolt 4. Até lá, a regra "done ⇔ versão" só passa a valer quando a migração do bolt 4 carimbar as tasks já concluídas na `v1`.

## 9. Respostas da validação (2026-10-28)

1. Reabrir task de versão fechada: pode, deixando um fantasma (R17–R17b).
2. Nomes: `v1`, incremento editável; renomear só a versão aberta (R20a).
3. Fechar versão: popover + Enter, sem versão vazia.
4. Avatar vazio = atribui a mim; outra pessoa = 2 cliques.
5. Várias menções: vale a última válida.
6. Interação: digitar + Enter = 1; contagem começa com o board aberto.
7. Convite por link, sem permissão por projeto.
8. Cycle time ignora quem não passou por Fazendo; throughput semanal; filtro pelo responsável atual.
9. Prioridade com 3 níveis; exclusão com confirmação; Cemitério para arquivar (R36–R38).
10. three.js: efeitos 3D em vez de fundo animado, decididos no design.
11. Postgres; continua rodando em iframe no `hub.cds.com.br`.

## 10. Decisões tomadas sem validação [D]

- Tasks enterradas ficam fora de todas as métricas, inclusive com fantasmas.
- Enterrar não muda coluna nem versão; Ressuscitar devolve para a mesma coluna.
- Excluir só existe dentro do Cemitério (fluxo: abandonar, enterrar, excluir).
- Link de convite vale 7 dias e uma única vez.
- Efeitos 3D: vórtice ao concluir e inclinação ao arrastar.
- Nome do produto: Motion (decidido em 2026-10-28).
- Feriados não são descontados do horário comercial.
- Atalhos extras: `a` atribui a mim (ou tira, se já sou eu), `#` enterra, `m` alterna Board/Métricas.
- Enterrar, ressuscitar e excluir não gravam transição (não são mudança de coluna).
- Tempo real: um evento remoto que chega durante um arrasto espera o arrasto terminar.
- Foto de perfil (R47): limite de 5 MB; guardada no Postgres, sem recorte nem redimensionamento; GIF anima mesmo com `prefers-reduced-motion`; a foto nova chega aos outros pela lista de pessoas (até 1 minuto), não por SSE.
- Redefinir senha (R48): link de 1 hora, no máximo 3 emails por hora por conta, sem confirmação da nova senha (um campo só, como no convite).
