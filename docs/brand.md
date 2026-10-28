# Marca

**Nome:** Motion. Conceito: o trabalho em movimento, puxado para o centro até ser concluído. A task concluída atravessa o horizonte de eventos e não volta, a não ser como fantasma. O nome aparece em `<title>`, no cabeçalho, na tela de entrada, no `README.md` e neste arquivo. (Os nomes de banco e Compose continuam `horizonte`, para não quebrar dados locais.)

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
| `--surface` | `#ffffff` | `#17171e` | cards (com 90% de opacidade) e campos |
| `--text` | `#121216` | `#edecef` | texto e logo |
| `--accent` | `#b83a08` | `#ff8a4c` | ação primária, foco |
| `--st-todo` | `#8b8994` | `#7d7b88` | A fazer |
| `--st-doing` | `#4f5fe0` | `#8b97ff` | Fazendo |
| `--st-done` | `#17945a` | `#4fd18b` | Concluído |

### Tema e vidro (R46)

O tema é `<html data-theme="light|dark">`, definido por `public/theme.js` antes da primeira pintura: vale a escolha salva em `localStorage.theme` ou, sem escolha, o sistema (e acompanha as mudanças do sistema). O botão sol/lua do cabeçalho alterna e salva.

O visual é vidro, no estilo do Chat-cds-web: manchas pequenas de cor fixas atrás de tudo, só vermelho e azul, em baixa opacidade e superfícies translúcidas com `backdrop-filter: blur(16px) saturate(140%)`, borda branca translúcida e brilho interno (`.glass` e `.glass-strong` em `styles.css`).

- Vidro: cabeçalho, colunas, campo rápido, popovers, gavetas, diálogos (com fundo desfocado), métricas, cartões de projeto e entrada. Sem `backdrop-filter`, o vidro vira uma superfície opaca.
- Cards de task **não** usam vidro: 500 desfoques por frame não arrastam bem. Eles usam `--surface` a 90% de opacidade.
- Contraste mínimo: texto 4.5:1 e elementos de interface 3:1, no pior caso (a mancha mais forte atrás do vidro). Por isso `--muted` e o `--accent` claro são mais escuros que o rascunho inicial.

## Tipografia

Inter Variable para tudo, com `cv11` e `ss01`. Números tabulares nas métricas. Monoespaçada do sistema só para `#n` e atalhos.

## Voz

Português direto, no imperativo e sem jargão. "Fechar v1.3", não "Encerrar ciclo de release". Mensagens de erro dizem o que fazer.
