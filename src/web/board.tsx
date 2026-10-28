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
import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { Link, useNavigate, useParams, useSearch } from "@tanstack/react-router"
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react"
import { api, unwrap } from "./api.ts"
import { type Board, type Card, moveCard, type Placement } from "./board-cache.ts"
import { pulseSpace } from "./effects/space-background.tsx"
import { playVortex, preloadVortex } from "./effects/vortex.ts"
import { useProjectEvents } from "./events.ts"
import { Graveyard } from "./graveyard.tsx"
import { InviteButton, ProjectSettings } from "./header-actions.tsx"
import { TaskPanel } from "./panel.tsx"
import { AssigneePicker, Avatar, EmptyAvatar, type User, useMe, useUsers } from "./people.tsx"
import { ProjectHeader } from "./project-header.tsx"
import { QuickCreate } from "./quick-create.tsx"
import type { View } from "./search.ts"
import { COLUMNS, PRIORITY_LABEL, STATUS_LABEL, type Status, useTaskMutations } from "./tasks.ts"
import { Button, ErrorText, Toast, type ToastMessage, usePrefersReducedMotion } from "./ui.tsx"
import { CloseVersion, VersionSelect } from "./versions.tsx"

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
const withTag = (columns: Columns, tag: string): Columns => ({
  todo: columns.todo.filter((c) => c.tags.includes(tag)),
  doing: columns.doing.filter((c) => c.tags.includes(tag)),
  done: columns.done.filter((c) => c.tags.includes(tag)),
})
// Small, muted, rounded-full chip (R41); the active filter is tinted with the accent.
export const chipClass = (active: boolean) =>
  `rounded-full px-2 py-0.5 font-mono text-[0.7rem] leading-none transition ${active ? "bg-accent/15 text-accent" : "bg-surface-2 text-muted"}`
const cardElement = (number: number, status?: Status) =>
  document.querySelector<HTMLElement>(
    `${status ? `[aria-labelledby="col-${status}"] ` : ""}[data-number="${number}"]`,
  )

export function BoardPage() {
  const { id, n } = useParams({ strict: false })
  const projectId = Number(id)
  const openNumber = n ? Number(n) : undefined
  const navigate = useNavigate()
  // R18: the Concluído filter lives in the URL (?v=<id>|all); absent means the current version.
  // R41: `tag` filters the whole board client-side; one tag at a time.
  const { v, tag } = useSearch({ strict: false })
  const viewKey = v === undefined ? "current" : String(v)
  const board = useQuery<Board>({
    queryKey: ["board", projectId, viewKey],
    queryFn: () =>
      unwrap(
        api.projects[":id"].board.$get({
          param: { id: String(projectId) },
          query: v === undefined ? {} : { v: String(v) },
        }),
      ),
    placeholderData: keepPreviousData,
  })
  const mutations = useTaskMutations(projectId, viewKey)
  const tagList = useQuery({
    queryKey: ["tags", projectId],
    queryFn: () => unwrap(api.projects[":id"].tags.$get({ param: { id: String(projectId) } })),
  })
  const users = useUsers().data ?? []
  const me = useMe().data
  const input = useRef<HTMLInputElement>(null)
  const [message, setMessage] = useState("")
  const [toast, setToast] = useState<ToastMessage | null>(null)
  const [drag, setDrag] = useState<{ number: number; columns: Columns } | null>(null)
  // Card to focus once it shows up (moves and creations re-mount cards).
  const focusAfterRender = useRef<{ number: number; status?: Status } | null>(null)
  // R4: the latest creation; `wait` is set when Esc arrives before the server answered.
  const lastCreated = useRef<{ number?: number; wait: boolean } | null>(null)
  const justDragged = useRef(false)
  const [graveyardOpen, setGraveyardOpen] = useState(false)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))
  const dismissToast = useCallback(() => setToast(null), [])
  const showError = (e: Error) => setToast({ text: e.message, tone: "error" })

  // R31: other tabs' changes arrive over SSE; they wait while a card is being dragged here.
  useProjectEvents(projectId, drag !== null)

  const allColumns = board.data?.columns
  // R41: the filter hides cards (ghosts too) without touching data, so counts and keyboard navigation follow it.
  const columns = allColumns && tag ? withTag(allColumns, tag) : allColumns

  const requestMove = (number: number, status: Status, placement: Placement = {}) => {
    if (!allColumns) return
    const origin = statusIn(allColumns, number)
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
      pulseSpace()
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

  const selectView = (next: View) =>
    navigate({
      to: "/p/$id",
      params: { id: String(projectId) },
      search: (prev) => ({ tag: prev.tag, ...(next === board.data?.version.id ? {} : { v: next }) }),
    })

  const filterByTag = (next: string | undefined) =>
    navigate({
      to: "/p/$id",
      params: { id: String(projectId) },
      search: (prev) => ({ ...prev, tag: next }),
    })

  // R19: closing switches Concluído back to the new current version (no `v` in the URL).
  const closeCurrentVersion = async (name: string) => {
    const { closed, opened } = await mutations.closeVersion.mutateAsync(name)
    await navigate({
      to: "/p/$id",
      params: { id: String(projectId) },
      search: (prev) => ({ tag: prev.tag }),
      replace: true,
    })
    setToast({ text: `${closed.name} fechada · ${opened.name} aberta`, tone: "ok" })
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

  // R5 R8: null clears the assignee.
  const assign = (number: number, assigneeId: number | null) => {
    setToast(null)
    mutations.patch.mutate({ number, assigneeId }, { onError: showError })
  }

  // R36: no confirmation; the toast offers "Desfazer".
  const bury = (number: number) => {
    if (columns) {
      const cards = columns[statusIn(columns, number) ?? "todo"]
      const i = cards.findIndex((c) => c.number === number)
      const next = cards[i + 1] ?? cards[i - 1]
      if (next) focusAfterRender.current = { number: next.number }
    }
    setToast({
      text: `#${number} enterrada`,
      tone: "ok",
      action: {
        label: "Desfazer",
        run: () => {
          focusAfterRender.current = { number }
          mutations.restore.mutate(number, { onError: showError })
        },
      },
    })
    mutations.bury.mutate(number, { onError: showError })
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
      if (openNumber !== undefined || graveyardOpen) return // an open drawer owns the keyboard
      if ((e.target as HTMLElement).closest?.("[data-popover-panel]")) return
      if (e.key === "m") {
        e.preventDefault()
        navigate({ to: "/p/$id/metricas", params: { id: String(projectId) } })
        return
      }
      // The card (or its avatar button) that has focus.
      const current =
        Number(
          (document.activeElement as HTMLElement | null)?.closest<HTMLElement>("[data-card]")?.dataset.card,
        ) || undefined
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
      } else if (current && e.key === "a" && me) {
        // R8 by keyboard: assign to me, or take myself off when I already own it.
        e.preventDefault()
        const mine =
          Object.values(columns)
            .flat()
            .find((c) => c.number === current)?.assigneeId === me.id
        assign(current, mine ? null : me.id)
      } else if (current && e.key === "#") {
        e.preventDefault()
        bury(current)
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
  const { project, version, versions, archivedCount } = board.data
  const ghosts = tag ? board.data.ghosts.filter((g) => g.tags.includes(tag)) : board.data.ghosts
  const selected = v ?? version.id
  // R21: known from the cards when Concluído shows the current version (or all); a closed version's view
  // cannot tell, so the button stays enabled there and the server answers 422.
  const canClose =
    selected !== "all" && selected !== version.id
      ? true
      : columns.done.some((c) => c.versionId === version.id)
  const view = drag ? (tag ? withTag(drag.columns, tag) : drag.columns) : columns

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
      <ProjectHeader
        projectId={projectId}
        name={project.name}
        active="board"
        legend={
          <p className="hidden items-center gap-1.5 text-xs text-muted 2xl:flex">
            <kbd>c</kbd> nova <span aria-hidden="true">·</span> <kbd>j</kbd>
            <kbd>k</kbd> navegar <span aria-hidden="true">·</span> <kbd>h</kbd>
            <kbd>l</kbd> / <kbd>1</kbd>–<kbd>3</kbd> mover <span aria-hidden="true">·</span> <kbd>Enter</kbd>{" "}
            abrir <span aria-hidden="true">·</span> <kbd>a</kbd> atribuir a mim{" "}
            <span aria-hidden="true">·</span> <kbd>#</kbd> enterrar <span aria-hidden="true">·</span>{" "}
            <kbd>m</kbd> métricas
          </p>
        }
      >
        <Button variant="ghost" className="h-8 gap-1.5 px-2.5" onClick={() => setGraveyardOpen(true)}>
          Cemitério
          <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-surface-2 px-1.5 text-xs tabular-nums text-muted">
            {archivedCount}
          </span>
        </Button>
        <ProjectSettings
          name={project.name}
          ghostsInMetrics={project.ghostsInMetrics}
          onSave={(patch) => mutations.project.mutateAsync(patch)}
        />
      </ProjectHeader>
      <QuickCreate
        inputRef={input}
        users={users}
        tags={tagList.data ?? []}
        onCreate={create}
        onEscapeEmpty={focusLast}
        trailing={
          tag && (
            <button
              type="button"
              data-tag-filter={tag}
              aria-label={`Limpar filtro #${tag}`}
              onClick={() => filterByTag(undefined)}
              className="flex h-7 items-center gap-1.5 rounded-full bg-accent px-2.5 font-mono text-xs text-accent-fg hover:brightness-110"
            >
              #{tag}
              <span aria-hidden="true">×</span>
            </button>
          )
        }
      />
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
              controls={
                status === "done" && (
                  <>
                    <VersionSelect
                      versions={versions}
                      selected={selected}
                      onSelect={selectView}
                      onRename={(id, name) => mutations.renameVersion.mutateAsync({ id, name })}
                    />
                    <CloseVersion
                      projectId={projectId}
                      currentName={version.name}
                      enabled={canClose}
                      onClose={closeCurrentVersion}
                    />
                  </>
                )
              }
            >
              <SortableContext
                items={view[status].map((c) => String(c.number))}
                strategy={verticalListSortingStrategy}
              >
                {view[status].map((card) => (
                  <SortableCard
                    key={card.number}
                    card={card}
                    status={status}
                    projectId={projectId}
                    users={users}
                    meId={me?.id}
                    onAssign={assign}
                    onTag={filterByTag}
                    activeTag={tag}
                    versionChip={status === "done" && selected === "all"}
                  />
                ))}
              </SortableContext>
              {/* R17: ghosts of the shown version(s), after the live cards; read-only and outside the dnd context. */}
              {status === "done" &&
                ghosts.map((g) => (
                  <GhostCard
                    key={`ghost-${g.versionId}-${g.number}`}
                    ghost={g}
                    projectId={projectId}
                    users={users}
                    showVersion={selected === "all"}
                  />
                ))}
              {view[status].length === 0 && (status !== "done" || ghosts.length === 0) && (
                <li className="grid min-h-20 place-items-center rounded-xl border border-dashed border-border px-3 text-center text-xs text-muted">
                  {tag ? `Nenhuma task com #${tag} aqui.` : EMPTY[status]}
                </li>
              )}
            </Column>
          ))}
        </div>
        <DragOverlay dropAnimation={{ duration: 180, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" }}>
          {dragged && (
            <Tilt>
              <CardFace card={dragged} users={users} className="scale-[1.03] shadow-float" />
            </Tilt>
          )}
        </DragOverlay>
      </DndContext>
      {openNumber !== undefined && (
        <TaskPanel
          key={openNumber}
          projectId={projectId}
          number={openNumber}
          status={statusIn(allColumns ?? columns, openNumber)}
          onClose={() => {
            focusAfterRender.current = { number: openNumber }
            navigate({ to: "/p/$id", params: { id: String(projectId) }, search: (prev) => prev })
          }}
          onMove={(status) => requestMove(openNumber, status)}
          onPatch={(patch) =>
            mutations.patch.mutate({ number: openNumber, ...patch }, { onError: showError })
          }
          onBury={() => {
            bury(openNumber)
            navigate({ to: "/p/$id", params: { id: String(projectId) }, search: (prev) => prev })
          }}
        />
      )}
      {graveyardOpen && (
        <Graveyard
          projectId={projectId}
          onClose={() => setGraveyardOpen(false)}
          onRestore={(number) => mutations.restore.mutate(number, { onError: showError })}
          onDelete={(number) => mutations.remove.mutateAsync(number)}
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
  controls?: ReactNode
  children: ReactNode
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `col:${props.status}` })
  return (
    <section
      aria-labelledby={`col-${props.status}`}
      className={`flex min-h-0 flex-col pane rounded-2xl transition-colors ${isOver ? "border-text/25!" : ""}`}
    >
      <div className="flex h-12 shrink-0 items-center gap-2 px-4 text-sm font-medium">
        <h2 id={`col-${props.status}`} className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="size-2 rounded-full"
            style={{ background: `var(--st-${props.status})` }}
          />
          {props.title}
        </h2>
        {props.controls}
        <span className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-surface px-1.5 text-xs font-medium tabular-nums text-muted">
          <span aria-hidden="true">{props.count}</span>
          <span className="sr-only">{props.count} tasks</span>
        </span>
      </div>
      <ul ref={setNodeRef} className="flex min-h-24 flex-1 flex-col gap-2.5 overflow-y-auto px-3 pt-1 pb-3">
        {props.children}
      </ul>
    </section>
  )
}

function SortableCard({
  card,
  status,
  projectId,
  users,
  meId,
  onAssign,
  onTag,
  activeTag,
  versionChip,
}: {
  card: Card
  status: Status
  projectId: number
  users: User[]
  meId: number | undefined
  onAssign: (number: number, assigneeId: number | null) => void
  onTag: (tag: string | undefined) => void
  activeTag: string | undefined
  versionChip: boolean
}) {
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({
    id: String(card.number),
    disabled: card.pending,
  })
  const assignee = users.find((u) => u.id === card.assigneeId)
  return (
    <li
      ref={setNodeRef}
      data-card={card.number}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`relative ${isDragging ? "opacity-30" : ""}`}
    >
      {/* Pointer-only drag; the keyboard alternative is h/l and 1–3 on the focused card. */}
      {card.pending ? (
        <CardFace card={card} users={users} className="opacity-60" />
      ) : (
        <>
          <Link
            to="/p/$id/t/$n"
            params={{ id: String(projectId), n: String(card.number) }}
            search={(prev) => prev}
            data-number={card.number}
            className="block rounded-xl"
            {...listeners}
          >
            <CardFace card={card} users={users} status={status} interactive versionChip={versionChip} />
          </Link>
          {/* R41: outside the link too, so a chip click neither opens the panel nor starts a drag. The face
              reserves the same space with an invisible copy. */}
          {card.tags.length > 0 && (
            <span className="pointer-events-none absolute right-[3.125rem] bottom-3.5 left-3.5 flex flex-wrap gap-1">
              {card.tags.map((t) => (
                <button
                  key={t}
                  type="button"
                  data-tag={t}
                  aria-pressed={t === activeTag}
                  aria-label={`Filtrar por #${t}`}
                  onClick={() => onTag(t === activeTag ? undefined : t)}
                  className={`pointer-events-auto ${chipClass(t === activeTag)} hover:text-accent`}
                >
                  #{t}
                </button>
              ))}
            </span>
          )}
          {/* Outside the link on purpose: clicking the avatar must neither open the panel nor start a drag (R8). */}
          {card.assigneeId === null ? (
            <button
              type="button"
              aria-label="Atribuir a mim"
              title="Atribuir a mim (a)"
              disabled={meId === undefined}
              onClick={() => meId !== undefined && onAssign(card.number, meId)}
              className="absolute top-3.5 right-3.5 rounded-full transition hover:text-accent [&>span]:hover:border-text/40"
            >
              <EmptyAvatar />
            </button>
          ) : (
            <AssigneePicker
              users={users}
              value={card.assigneeId}
              onPick={(id) => onAssign(card.number, id)}
              className="absolute top-3.5 right-3.5"
              trigger={(p) => (
                <button
                  type="button"
                  {...p}
                  aria-label={`Responsável: ${assignee?.name ?? "..."}. Alterar`}
                  title={assignee?.name}
                  className="rounded-full transition hover:brightness-125"
                >
                  <Avatar user={assignee ?? { id: card.assigneeId ?? 0, name: "" }} />
                </button>
              )}
            />
          )}
        </>
      )}
    </li>
  )
}

type Ghost = Board["ghosts"][number]

const GhostIcon = ({ versionName }: { versionName: string }) => (
  <svg
    role="img"
    aria-label={`Fantasma: reaberta depois de concluída em ${versionName}`}
    width="16"
    height="16"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.3"
    strokeLinejoin="round"
    className="shrink-0"
  >
    <path d="M3 14V7a5 5 0 0 1 10 0v7l-1.7-1.3L9.7 14 8 12.7 6.3 14l-1.6-1.3z" />
    <circle cx="6.3" cy="7" r=".7" fill="currentColor" />
    <circle cx="9.7" cy="7" r=".7" fill="currentColor" />
  </svg>
)

// R17: the closed version still shows a task that was reopened — muted, dashed, never draggable;
// the click opens the real task.
function GhostCard({
  ghost,
  projectId,
  users,
  showVersion,
}: {
  ghost: Ghost
  projectId: number
  users: User[]
  showVersion: boolean
}) {
  return (
    <li data-ghost={`${ghost.versionId}-${ghost.number}`}>
      <Link
        to="/p/$id/t/$n"
        params={{ id: String(projectId), n: String(ghost.number) }}
        search={(prev) => prev}
        className="flex items-start gap-3 rounded-xl border border-dashed border-border bg-surface-2/60 p-3.5 text-muted transition hover:border-text/25 hover:text-text"
      >
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 font-mono text-[0.7rem]">
            <GhostIcon versionName={ghost.versionName} />#{ghost.number}
            {showVersion && (
              <span className="rounded-md bg-surface-2 px-1.5 py-0.5">{ghost.versionName}</span>
            )}
          </span>
          <span className="mt-1 block text-sm leading-snug [overflow-wrap:anywhere]">{ghost.title}</span>
        </span>
        <span className="size-6 shrink-0 opacity-60">
          {ghost.assigneeId === null ? (
            <EmptyAvatar />
          ) : (
            <Avatar
              user={users.find((u) => u.id === ghost.assigneeId) ?? { id: ghost.assigneeId, name: "" }}
            />
          )}
        </span>
      </Link>
    </li>
  )
}

export const dueFormat = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short" })
export const PRIORITY_CHIP = {
  high: "bg-danger/10 text-danger",
  medium: "bg-accent/10 text-accent",
  low: "bg-surface-2 text-muted",
} as const
export const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

// R9: priority and due date show up as chips only when filled; an overdue date turns to the warning colour.
function CardFace({
  card,
  users,
  status,
  className = "",
  interactive = false,
  versionChip = false,
}: {
  card: Card
  users: User[]
  status?: Status
  className?: string
  interactive?: boolean
  versionChip?: boolean
}) {
  const overdue = card.dueDate !== null && status !== "done" && card.dueDate < today()
  const [y, m, d] = (card.dueDate ?? "").split("-").map(Number)
  return (
    <div
      className={`flex animate-fade-up items-start gap-3 rounded-xl border border-border bg-surface p-3.5 shadow-card transition-[transform,box-shadow,border-color] duration-150 ${interactive ? "hover:-translate-y-0.5 hover:border-text/25 hover:shadow-float [a:focus-visible>&]:border-text/40" : ""} ${className}`}
    >
      <span className="min-w-0 flex-1">
        <span className="block font-mono text-[0.7rem] text-muted">
          {card.pending ? "criando…" : `#${card.number}`}
        </span>
        <span className="mt-1 block text-sm leading-snug [overflow-wrap:anywhere]">{card.title}</span>
        {(versionChip && card.versionName) || card.pastVersions.length > 0 ? (
          <span className="mt-2 flex flex-wrap gap-1.5 text-[0.7rem] text-muted">
            {versionChip && card.versionName && (
              <span data-chip="version" className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono">
                {card.versionName}
              </span>
            )}
            {/* R17a */}
            {card.pastVersions.length > 0 && (
              <span data-chip="past">já concluída em {card.pastVersions.join(", ")}</span>
            )}
          </span>
        ) : null}
        {(card.priority || card.dueDate) && (
          <span className="mt-2 flex flex-wrap gap-1.5">
            {card.priority && (
              <span
                data-chip="priority"
                className={`rounded-md px-1.5 py-0.5 text-[0.7rem] font-medium ${PRIORITY_CHIP[card.priority]}`}
              >
                <span className="sr-only">Prioridade: </span>
                {PRIORITY_LABEL[card.priority]}
              </span>
            )}
            {card.dueDate && (
              <span
                data-chip="due"
                data-overdue={overdue}
                className={`rounded-md px-1.5 py-0.5 text-[0.7rem] font-medium ${overdue ? "bg-warning-bg text-warning" : "bg-surface-2 text-muted"}`}
              >
                <span className="sr-only">Prazo{overdue ? " vencido" : ""}: </span>
                {dueFormat.format(new Date(y as number, (m as number) - 1, d))}
              </span>
            )}
          </span>
        )}
        {card.tags.length > 0 && (
          <span
            data-slot="tags"
            aria-hidden={interactive || undefined}
            className={`mt-2 flex flex-wrap gap-1 ${interactive ? "invisible" : ""}`}
          >
            {card.tags.map((t) => (
              <span key={t} className={chipClass(false)}>
                #{t}
              </span>
            ))}
          </span>
        )}
      </span>
      {/* The slot keeps the layout; interactive cards get their avatar button on top (see SortableCard). */}
      <span data-slot="avatar" className="size-6 shrink-0">
        {!interactive &&
          (card.assigneeId === null ? (
            <EmptyAvatar />
          ) : (
            <Avatar user={users.find((u) => u.id === card.assigneeId) ?? { id: card.assigneeId, name: "" }} />
          ))}
      </span>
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
