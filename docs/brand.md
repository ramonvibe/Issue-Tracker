# Marca

**Nome provisório:** Horizonte (de "horizonte de eventos"). A ideia: uma task concluída atravessa o horizonte e não volta, a não ser como fantasma. O nome aparece só em `<title>`, no cabeçalho e neste arquivo.

## Logo

Um núcleo sólido com 6 pás em espiral girando no sentido horário: um buraco negro visto de cima. A fonte é `src/web/index.html`, que tem `#bh-blade` (uma pá) e `#bh-mark` (a logo completa). Na interface, a logo entra com `<svg><use href="#bh-mark"/></svg>` e herda `currentColor`. O favicon é `src/web/public/favicon.svg`.

- Sempre em uma cor só: `--text` sobre `--bg`. Nunca com gradiente.
- Tamanho mínimo de 16 px. No cabeçalho, 22 px.

## Movimento

- **Carregamento** (`#boot`, CSS puro): as pás giram para dentro e o núcleo cresce até 1,5×; depois elas saem girando e o núcleo encolhe. O ciclo dura 1,8 s, com 35 ms de atraso entre as pás.
- **Concluir** (three.js, sob demanda): a task é sugada por um mini vórtice no lugar do card.
- **Arrastar:** o card inclina em 3D (perspectiva CSS) na direção do movimento.
- Durações de interface entre 150 e 250 ms, com `cubic-bezier(0.2, 0.8, 0.2, 1)`. Com `prefers-reduced-motion`, tudo para.

## Cor

Neutros quentes no tema claro e quase preto no escuro. O acento é o laranja do disco de acreção, e só aparece em ações primárias e no foco.

| Token | Claro | Escuro | Uso |
| --- | --- | --- | --- |
| `--bg` | `#f6f5f2` | `#07070a` | fundo |
| `--surface` | `#ffffff` | `#111116` | cards e painéis |
| `--text` | `#121216` | `#edecef` | texto e logo |
| `--accent` | `#c2410c` | `#ff8a4c` | ação primária, foco |
| `--st-todo` | `#8b8994` | `#7d7b88` | A fazer |
| `--st-doing` | `#4f5fe0` | `#8b97ff` | Fazendo |
| `--st-done` | `#17945a` | `#4fd18b` | Concluído |

## Tipografia

Inter Variable para tudo, com `cv11` e `ss01`. Números tabulares nas métricas. Monoespaçada do sistema só para `#n` e atalhos.

## Voz

Português direto, no imperativo e sem jargão. "Fechar v1.3", não "Encerrar ciclo de release". Mensagens de erro dizem o que fazer.
