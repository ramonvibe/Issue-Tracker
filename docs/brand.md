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

"Espaço profundo": neutros frios (gelo no claro, quase preto azulado no escuro) e um acento violeta elétrico. O acento só aparece em ações primárias. Bordas são neutras; o foco usa um contorno neutro.

| Token | Claro | Escuro | Uso |
| --- | --- | --- | --- |
| `--bg` | `#f5f6fa` | `#05060b` | fundo |
| `--surface` | `#ffffff` | `#10121c` | cards, campos, popovers |
| `--pane` | `#eef0f6` a 62% | `#151826` a 50% | colunas e barras (deixam o espaço aparecer) |
| `--text` | `#0b0d17` | `#e9ebf5` | texto e logo |
| `--muted` | `#545b72` | `#9aa1bb` | texto secundário |
| `--accent` | `#5b3df5` | `#8b72ff` | ação primária |
| `--st-todo` | `#7b8299` | `#7f87a3` | A fazer |
| `--st-doing` | `#3f63f5` | `#6f8cff` | Fazendo |
| `--st-done` | `#0b9a6c` | `#3ddc97` | Concluído |
| `--space-star` / `--space-glow` | `#7d86b8` / `#8b72ff` | `#c9d2ff` / `#8b72ff` | fundo three.js |

### Tema (R46)

O tema é `<html data-theme="light|dark">`, definido por `public/theme.js` antes da primeira pintura. Vale a escolha salva em `localStorage.theme`; sem escolha, vale o sistema, e o tema acompanha as mudanças dele. O botão sol/lua do cabeçalho alterna e salva.

Sem vidro e sem blur. O cabeçalho não tem fundo, só a linha inferior. `.pane` (`--pane`, translúcido) é usado em colunas e barras; `.pane-strong` (`--surface`) em popovers, gavetas e diálogos. Os cards de task usam `--surface`. O contraste mínimo é 4.5:1 para texto e 3:1 para elementos de interface.

### Fundo de espaço

`effects/space-scene.ts` (three.js, carregado depois da primeira pintura): campo de estrelas e, no canto superior direito, o disco de acreção de um buraco negro, a logo vista de lado. No tema claro, o mesmo disco é desenhado em nanquim (`--text` para `--muted`). Nos dois temas o centro tem a cor do fundo, então nenhuma forma sólida fica atrás de texto. As partículas internas giram mais rápido. Quando uma task chega em Concluído, o disco acelera por um instante. Roda a 30 fps, pausa com a aba oculta, segue o tema e fica parado com `prefers-reduced-motion`. Sem WebGL, fica o `--bg` liso.

## Tipografia

Inter Variable para tudo, com `cv11` e `ss01`. Números tabulares nas métricas. Monoespaçada do sistema só para `#n` e atalhos.

## Voz

Português direto, no imperativo e sem jargão. "Fechar v1.3", não "Encerrar ciclo de release". Mensagens de erro dizem o que fazer.
