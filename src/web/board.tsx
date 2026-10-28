import {
  closestCorners,
  DndContext,
  type DragEndEvent,
  type DragOverEvent,
  DragOverlay,
  PointerSensor,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core"
import { arrayMove, SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import { useQuery } from "@tanstack/react-query"
import { Link, useNavigate, useParams } from "@tanstack/react-router"
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react"
import { api, unwrap } from "./api.ts"
import { type Board, type Card, moveCard, type Placement } from "./board-cache.ts"
import { playVortex, preloadVortex } from "./effects/vortex.ts"
import { COLUMNS, STATUS_LABEL, type Status, useTaskMutations } from "./tasks.ts"
import { ErrorText, inputClass, Toast, type ToastMessage, usePrefersReducedMotion } from "./ui.tsx"

type Columns = Board["columns"]

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
const statusIn = (columns: Columns, number: number) =>
  COLUMNS.find((c) => columns[c.status].some((i) => i.number === number))?.status
const neighbours = (cards: Card[], number: number): Placement => {
  const i = cards.findIndex((c) => c.number === number)
  return { after: cards[i - 1]?.number, before: cards[i + 1]?.number }
}
const cardElement = (number: number, status?: Status) =>
  document.querySelector<HTMLElement>(`${status ? `#col-${status} + ul ` : ""}[data-number="${number}"]`)

export function MetricsPlaceholder() {
  const { id } = useParams({ strict: false })
  return (
    <main className="mx-auto grid max-w-3xl gap-3 px-4 py-10">
      <h1 className="text-xl font-semibold">Métricas</h1>
      <p className="text-sm text-muted">Em breve.</p>
      <Link to="/p/$id" params={{ id: id ?? "" }} className="text-sm text-accent">
        Voltar ao board
      </Link>
    </main>
  )
}

export function BoardPage() {
  const { id, n } = useParams({ strict: false })
  const projectId = Number(id)
  const openNumber = n ? Number(n) : undefined
  const navigate = useNavigate()
  const board = useQuery<Board>({
    queryKey: ["board", projectId],
    queryFn: () => unwrap(api.projects[":id"].board.$get({ param: { id: String(projectId) } })),
  })
  const mutations = useTaskMutations(projectId)
  const input = useRef<HTMLInputElement>(null)
  const [message, setMessage] = useState("")
  const [toast, setToast] = useState<ToastMessage | null>(null)
  const [drag, setDrag] = useState<{ number: number; columns: Columns } | null>(null)
  // Card to focus once it shows up (moves and creations re-mount cards).
  const focusAfterRender = useRef<{ number: number; status?: Status } | null>(null)
  // R4: the latest creation; `wait` is set when Esc arrives before the server answered.
  const lastCreated = useRef<{ number?: number; wait: boolean } | null>(null)
  const justDragged = useRef(false)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))
  const dismissToast = useCallback(() => setToast(null), [])
  const showError = (e: Error) => setToast({ text: e.message, tone: "error" })

  const columns = board.data?.columns

  const requestMove = (number: number, status: Status, placement: Placement = {}) => {
    if (!columns) return
    const origin = statusIn(columns, number)
    setToast(null)
    focusAfterRender.current = { number, status }
    if (status === "done" && origin !== "done") {
      // The task crosses the event horizon: the vortex plays where the card lands. The optimistic update
      // renders a few frames later (onMutate is async), so wait for the card for up to ~10 frames.
      const land = (tries: number) => {
        const landed = cardElement(number, "done")
        if (landed) playVortex(landed.getBoundingClientRect())
        else if (tries) requestAnimationFrame(() => land(tries - 1))
      }
      requestAnimationFrame(() => land(10))
    }
    mutations.move.mutateAsync({ number, status, ...placement }).then(
      () => setMessage(`#${number} movida para ${STATUS_LABEL[status]}`),
      (e: Error) => {
        // The rollback re-mounts the card in its old column; give it focus back.
        focusAfterRender.current = { number, status: origin }
        showError(e)
      },
    )
  }

  const create = (title: string) => {
    const mine: { number?: number; wait: boolean } = { wait: false }
    lastCreated.current = mine
    setToast(null)
    mutations.create.mutateAsync(title).then(
      (task) => {
        mine.number = task.number
        setMessage(`#${task.number} criada`)
        if (mine.wait && lastCreated.current === mine) focusAfterRender.current = { number: task.number }
      },
      (e: Error) => {
        if (lastCreated.current === mine) lastCreated.current = null
        showError(e)
      },
    )
  }

  const focusLast = () => {
    const last = lastCreated.current
    if (last && last.number === undefined) {
      last.wait = true
      return
    }
    const number = last?.number ?? columns?.todo.find((c) => !c.pending)?.number
    if (number === undefined) return
    focusAfterRender.current = { number }
    cardElement(number)?.focus()
  }

  useEffect(preloadVortex, [])

  useEffect(() => {
    const target = focusAfterRender.current
    if (!target || openNumber !== undefined || drag) return
    const active = document.activeElement
    if (active === input.current && input.current?.value) {
      focusAfterRender.current = null // the person is typing the next task: do not steal focus
      return
    }
    const el = cardElement(target.number, target.status)
    if (!el) return
    if (el !== active) el.focus()
    focusAfterRender.current = null
  })

  useEffect(() => {
    if (!columns) return
    const grid = COLUMNS.map((c) => columns[c.status].filter((i) => !i.pending).map((i) => i.number))
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return
      if (openNumber !== undefined) return // the open panel owns the keyboard
      const current = Number((document.activeElement as HTMLElement | null)?.dataset.number) || undefined
      const col = current ? grid.findIndex((nums) => nums.includes(current)) : -1
      const row = col >= 0 ? (grid[col] as number[]).indexOf(current as number) : -1
      const focus = (number: number | undefined) => {
        if (number === undefined) return
        e.preventDefault()
        cardElement(number)?.focus()
      }
      const columnKey =
        { h: col - 1, l: col + 1 }[e.key] ?? (/^[1-3]$/.test(e.key) ? Number(e.key) - 1 : null)

      if (e.key === "c") {
        e.preventDefault()
        input.current?.focus()
      } else if (col < 0 && ["j", "k", "ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"].includes(e.key)) {
        focus(grid.flat()[0])
      } else if (e.key === "j" || e.key === "ArrowDown") {
        focus(grid[col]?.[row + 1])
      } else if (e.key === "k" || e.key === "ArrowUp") {
        focus(grid[col]?.[row - 1])
      } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        const step = e.key === "ArrowLeft" ? -1 : 1
        for (let c = col + step; c >= 0 && c < grid.length; c += step) {
          const nums = grid[c] as number[]
          if (nums.length) return focus(nums[Math.min(row, nums.length - 1)])
        }
      } else if (current && columnKey !== null && COLUMNS[columnKey] && columnKey !== col) {
        e.preventDefault()
        requestMove(current, COLUMNS[columnKey].status) // R11: keyboard moves land on top of the column
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })

  if (!board.data || !columns) {
    return (
      <main className="mx-auto grid max-w-3xl gap-3 px-4 py-10">
        <ErrorText error={board.error} />
        {board.error && (
          <Link to="/" className="text-sm text-accent">
            Voltar aos projetos
          </Link>
        )}
      </main>
    )
  }
  const { project, version } = board.data
  const view = drag?.columns ?? columns

  const onDragOver = ({ active, over }: DragOverEvent) => {
    if (!over || !drag) return
    const number = Number(active.id)
    const overId = String(over.id)
    const from = statusIn(drag.columns, number)
    const to = overId.startsWith("col:")
      ? (overId.slice(4) as Status)
      : statusIn(drag.columns, Number(overId))
    if (!from || !to || from === to) return
    // Dropping on the column itself (not on a card) means the bottom.
    const placement = overId.startsWith("col:")
      ? { after: drag.columns[to].at(-1)?.number }
      : { before: Number(overId) }
    setDrag({
      number,
      columns: moveCard({ ...board.data, columns: drag.columns }, number, to, placement).columns,
    })
  }

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    const current = drag
    setDrag(null)
    justDragged.current = true
    setTimeout(() => {
      justDragged.current = false
    })
    if (!current || !over) return
    const number = Number(active.id)
    const status = statusIn(current.columns, number)
    if (!status) return
    let cards = current.columns[status]
    const overIndex = cards.findIndex((c) => String(c.number) === String(over.id))
    if (overIndex >= 0) {
      cards = arrayMove(
        cards,
        cards.findIndex((c) => c.number === number),
        overIndex,
      )
    }
    const placement = neighbours(cards, number)
    const original = statusIn(columns, number)
    const unchanged = neighbours(columns[original ?? status], number)
    if (status === original && placement.after === unchanged.after && placement.before === unchanged.before)
      return
    requestMove(number, status, placement)
  }

  const dragged =
    drag &&
    Object.values(drag.columns)
      .flat()
      .find((c) => c.number === drag.number)

  return (
    <main
      className="flex flex-col gap-4 p-4 md:h-[calc(100dvh-3rem)] md:px-6"
      onClickCapture={(e) => {
        if (justDragged.current) e.preventDefault()
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex items-center gap-2.5">
          <Link to="/" className="text-sm text-muted hover:text-text">
            Projetos
          </Link>
          <span aria-hidden="true" className="text-muted/50">
            /
          </span>
          <h1 className="text-base font-semibold">{project.name}</h1>
        </div>
        <p className="hidden items-center gap-1.5 text-xs text-muted lg:flex">
          <kbd>c</kbd> nova <span aria-hidden="true">·</span> <kbd>j</kbd>
          <kbd>k</kbd> navegar <span aria-hidden="true">·</span> <kbd>h</kbd>
          <kbd>l</kbd> / <kbd>1</kbd>–<kbd>3</kbd> mover <span aria-hidden="true">·</span> <kbd>Enter</kbd>{" "}
          abrir
        </p>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const field = e.currentTarget.elements.namedItem("title") as HTMLInputElement
          const title = field.value.trim()
          if (!title) return
          field.value = ""
          create(title)
        }}
      >
        <input
          ref={input}
          name="title"
          aria-label="Nova task"
          placeholder="Nova task… @pessoa para atribuir"
          maxLength={240}
          autoComplete="off"
          autoFocus
          className={`${inputClass} h-12 rounded-2xl px-4 text-base shadow-card`}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return
            e.preventDefault()
            if (e.currentTarget.value) e.currentTarget.value = ""
            else focusLast() // R4
          }}
        />
      </form>
      <p aria-live="polite" className="sr-only">
        {message}
      </p>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={({ active }) => setDrag({ number: Number(active.id), columns })}
        onDragOver={onDragOver}
        onDragEnd={onDragEnd}
        onDragCancel={() => setDrag(null)}
      >
        <div className="grid min-h-0 flex-1 gap-4 md:grid-cols-3">
          {COLUMNS.map(({ status, title }) => (
            <Column
              key={status}
              status={status}
              title={title}
              count={view[status].length}
              badge={status === "done" ? version.name : undefined}
            >
              <SortableContext
                items={view[status].map((c) => String(c.number))}
                strategy={verticalListSortingStrategy}
              >
                {view[status].map((card) => (
                  <SortableCard key={card.number} card={card} projectId={projectId} />
                ))}
              </SortableContext>
              {view[status].length === 0 && (
                <li className="grid min-h-20 place-items-center rounded-xl border border-dashed border-border px-3 text-center text-xs text-muted">
                  {EMPTY[status]}
                </li>
              )}
            </Column>
          ))}
        </div>
        <DragOverlay dropAnimation={{ duration: 180, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" }}>
          {dragged && (
            <Tilt>
              <CardFace card={dragged} className="scale-[1.03] shadow-float" />
            </Tilt>
          )}
        </DragOverlay>
      </DndContext>
      {openNumber !== undefined && (
        <TaskPanel
          key={openNumber}
          projectId={projectId}
          number={openNumber}
          onClose={() => {
            focusAfterRender.current = { number: openNumber }
            navigate({ to: "/p/$id", params: { id: String(projectId) } })
          }}
        />
      )}
      <Toast message={toast} onDismiss={dismissToast} />
    </main>
  )
}

const EMPTY: Record<Status, ReactNode> = {
  todo: "Nada a fazer. Digite acima e tecle Enter.",
  doing: "Nada em andamento. Tecle 2 num card.",
  done: "Nada concluído ainda. Tecle 3 num card.",
}

function Column(props: {
  status: Status
  title: string
  count: number
  badge?: string
  children: ReactNode
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `col:${props.status}` })
  return (
    <section
      aria-labelledby={`col-${props.status}`}
      className={`flex min-h-0 flex-col rounded-2xl border bg-surface-2/60 transition-colors ${isOver ? "border-accent/50 bg-accent/5" : "border-border"}`}
    >
      <h2
        id={`col-${props.status}`}
        className="flex h-12 shrink-0 items-center gap-2 px-4 text-sm font-medium"
      >
        <span
          aria-hidden="true"
          className="size-2 rounded-full"
          style={{ background: `var(--st-${props.status})` }}
        />
        {props.title}
        {props.badge && (
          <span className="rounded-md bg-surface px-1.5 py-0.5 font-mono text-[0.65rem] font-normal text-muted">
            {props.badge}
          </span>
        )}
        <span className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-surface px-1.5 text-xs font-medium tabular-nums text-muted">
          <span aria-hidden="true">{props.count}</span>
          <span className="sr-only">{props.count} tasks</span>
        </span>
      </h2>
      <ul ref={setNodeRef} className="flex min-h-24 flex-1 flex-col gap-2.5 overflow-y-auto px-3 pb-3">
        {props.children}
      </ul>
    </section>
  )
}

function SortableCard({ card, projectId }: { card: Card; projectId: number }) {
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({
    id: String(card.number),
    disabled: card.pending,
  })
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={isDragging ? "opacity-30" : ""}
    >
      {/* Pointer-only drag; the keyboard alternative is h/l and 1–3 on the focused card. */}
      {card.pending ? (
        <CardFace card={card} className="opacity-60" />
      ) : (
        <Link
          to="/p/$id/t/$n"
          params={{ id: String(projectId), n: String(card.number) }}
          data-number={card.number}
          className="block rounded-xl"
          {...listeners}
        >
          <CardFace card={card} interactive />
        </Link>
      )}
    </li>
  )
}

// The right-hand slot is reserved for the assignee avatar (bolt 3).
function CardFace({
  card,
  className = "",
  interactive = false,
}: {
  card: Card
  className?: string
  interactive?: boolean
}) {
  return (
    <div
      className={`flex animate-fade-up items-start gap-3 rounded-xl border border-border bg-surface p-3.5 shadow-card transition-[transform,box-shadow,border-color] duration-150 ${interactive ? "hover:-translate-y-0.5 hover:border-accent/40 hover:shadow-float [a:focus-visible>&]:border-accent" : ""} ${className}`}
    >
      <span className="min-w-0 flex-1">
        <span className="block font-mono text-[0.7rem] text-muted">
          {card.pending ? "criando…" : `#${card.number}`}
        </span>
        <span className="mt-1 block text-sm leading-snug [overflow-wrap:anywhere]">{card.title}</span>
      </span>
      <span aria-hidden="true" data-slot="avatar" className="size-6 shrink-0" />
    </div>
  )
}

// Brand motion: the dragged card leans toward where the pointer is going. Velocity-driven and eased back to flat;
// off with prefers-reduced-motion. CSS perspective only, no three.js.
function Tilt({ children }: { children: ReactNode }) {
  const el = useRef<HTMLDivElement>(null)
  const reduced = usePrefersReducedMotion()
  useEffect(() => {
    if (reduced) return
    let vx = 0
    let vy = 0
    let rx = 0
    let ry = 0
    let last: { x: number; y: number; t: number } | null = null
    const clamp = (v: number, max: number) => Math.max(-max, Math.min(max, v))
    const onMove = (e: PointerEvent) => {
      const t = performance.now()
      if (last) {
        const dt = Math.max(t - last.t, 1)
        vx = vx * 0.6 + ((e.clientX - last.x) / dt) * 0.4
        vy = vy * 0.6 + ((e.clientY - last.y) / dt) * 0.4
      }
      last = { x: e.clientX, y: e.clientY, t }
    }
    let frame = 0
    const tick = () => {
      vx *= 0.92 // the target decays when the pointer stops, so the card settles flat
      vy *= 0.92
      rx += (clamp(-vy * 10, 10) - rx) * 0.2
      ry += (clamp(vx * 14, 14) - ry) * 0.2
      if (el.current)
        el.current.style.transform = `perspective(600px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`
      frame = requestAnimationFrame(tick)
    }
    window.addEventListener("pointermove", onMove)
    frame = requestAnimationFrame(tick)
    return () => {
      window.removeEventListener("pointermove", onMove)
      cancelAnimationFrame(frame)
    }
  }, [reduced])
  return <div ref={el}>{children}</div>
}

const when = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" })

// Minimal drawer (the full panel is bolt 3): number, title and the transition history. Esc closes.
function TaskPanel({
  projectId,
  number,
  onClose,
}: {
  projectId: number
  number: number
  onClose: () => void
}) {
  const task = useQuery({
    queryKey: ["task", projectId, number],
    queryFn: () =>
      unwrap(api.projects[":id"].tasks[":n"].$get({ param: { id: String(projectId), n: String(number) } })),
  })
  const panel = useRef<HTMLElement>(null)
  useEffect(() => panel.current?.focus(), [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      e.preventDefault()
      onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })
  return (
    <>
      <div aria-hidden="true" className="fixed inset-0 z-30 bg-black/20" onClick={onClose} />
      <aside
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-label={`Task #${number}`}
        className="fixed inset-y-0 right-0 z-40 grid w-full max-w-md animate-slide-in content-start gap-5 overflow-y-auto border-l border-border bg-surface p-6 shadow-float outline-none"
      >
        <div className="flex items-center justify-between">
          <span className="font-mono text-sm text-muted">#{number}</span>
          <button
            type="button"
            onClick={onClose}
            className="text-sm text-muted hover:text-text"
            aria-label="Fechar painel"
          >
            Esc
          </button>
        </div>
        <ErrorText error={task.error} />
        {task.data && (
          <>
            <h2 className="text-lg font-semibold leading-snug [overflow-wrap:anywhere]">{task.data.title}</h2>
            <p className="flex items-center gap-2 text-sm text-muted">
              <span
                aria-hidden="true"
                className="size-2 rounded-full"
                style={{ background: `var(--st-${task.data.status})` }}
              />
              {STATUS_LABEL[task.data.status]}
            </p>
            <section aria-labelledby="history" className="grid gap-3">
              <h3 id="history" className="text-xs font-medium uppercase tracking-wide text-muted">
                Histórico
              </h3>
              <ol className="grid gap-2.5 text-sm">
                {task.data.transitions.map((t) => (
                  <li
                    key={`${t.at}-${t.to}`}
                    className="flex flex-wrap items-baseline justify-between gap-x-3"
                  >
                    <span>
                      {t.from
                        ? `${STATUS_LABEL[t.from]} → ${STATUS_LABEL[t.to]}`
                        : `Criada em ${STATUS_LABEL[t.to]}`}
                    </span>
                    <span className="text-xs tabular-nums text-muted">
                      {when.format(new Date(t.at))}
                      {t.actor ? ` · ${t.actor}` : ""}
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          </>
        )}
      </aside>
    </>
  )
}
