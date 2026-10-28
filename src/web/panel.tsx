import { useQuery } from "@tanstack/react-query"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { api, unwrap } from "./api.ts"
import { AssigneePicker, Avatar, EmptyAvatar, type User, useUsers } from "./people.tsx"
import {
  COLUMNS,
  PRIORITY_LABEL,
  STATUS_LABEL,
  type Status,
  type TaskDetail,
  type TaskPatch,
} from "./tasks.ts"
import { Button, ErrorText, textareaClass } from "./ui.tsx"

const when = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" })
const PRIORITIES = ["high", "medium", "low"] as const

const segment = (active: boolean) =>
  `h-8 rounded-lg px-3 text-sm transition ${active ? "bg-accent text-accent-fg" : "bg-surface-2 text-muted hover:text-text"}`

// R9: an empty optional field is just its "+" button; filled (or just opened) it shows the field.
function Optional({
  label,
  shown,
  onShow,
  onClear,
  children,
}: {
  label: string
  shown: boolean
  onShow: () => void
  onClear: () => void
  children: ReactNode
}) {
  if (!shown) {
    return (
      <button
        type="button"
        onClick={onShow}
        className="justify-self-start text-sm text-muted hover:text-accent"
      >
        + {label}
      </button>
    )
  }
  return (
    <section className="grid gap-1.5">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-medium uppercase tracking-wide text-muted">{label}</h3>
        <button
          type="button"
          aria-label={`Limpar ${label.toLowerCase()}`}
          onClick={onClear}
          className="text-xs text-muted hover:text-text"
        >
          Limpar
        </button>
      </div>
      {children}
    </section>
  )
}

// R9 R5 R8: the task drawer. Esc closes it (unless a title edit or a popover owns the key).
export function TaskPanel({
  projectId,
  number,
  status,
  onClose,
  onMove,
  onPatch,
  onBury,
}: {
  projectId: number
  number: number
  // Column as the board knows it right now (optimistic), falling back to the loaded task.
  status: Status | undefined
  onClose: () => void
  onMove: (status: Status) => void
  onPatch: (patch: TaskPatch) => void
  onBury: () => void
}) {
  const task = useQuery({
    queryKey: ["task", projectId, number],
    queryFn: () =>
      unwrap(api.projects[":id"].tasks[":n"].$get({ param: { id: String(projectId), n: String(number) } })),
  })
  const users = useUsers().data ?? []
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
  const data = task.data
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
          <div className="flex items-center gap-1">
            <Button variant="ghost" className="h-8 px-2.5" onClick={onBury}>
              Enterrar
            </Button>
            <button
              type="button"
              onClick={onClose}
              className="px-2 text-sm text-muted hover:text-text"
              aria-label="Fechar painel"
            >
              Esc
            </button>
          </div>
        </div>
        <ErrorText error={task.error} />
        {data && (
          <Fields
            // Remount when the server copy changes under us, so the inputs pick up remote edits.
            key={`${data.title}|${data.description ?? ""}`}
            data={data}
            status={status ?? data.status}
            users={users}
            onMove={onMove}
            onPatch={onPatch}
          />
        )}
      </aside>
    </>
  )
}

function Fields({
  data,
  status,
  users,
  onMove,
  onPatch,
}: {
  data: TaskDetail
  status: Status
  users: User[]
  onMove: (status: Status) => void
  onPatch: (patch: TaskPatch) => void
}) {
  const [title, setTitle] = useState(data.title)
  const [open, setOpen] = useState({ description: false, priority: false, dueDate: false })
  const show = (k: keyof typeof open, on = true) => setOpen((o) => ({ ...o, [k]: on }))
  const [due, setDue] = useState(data.dueDate ?? "")
  // Follow remote edits of the date; typing half a date never reaches the server, so it is not overwritten.
  useEffect(() => setDue(data.dueDate ?? ""), [data.dueDate])
  const assignee = users.find((u) => u.id === data.assigneeId)
  const saveTitle = () => {
    const next = title.trim()
    if (next && next !== data.title) onPatch({ title: next })
    else setTitle(data.title)
  }
  const clear = (k: keyof typeof open, patch: TaskPatch) => {
    show(k, false)
    onPatch(patch)
  }
  return (
    <>
      <input
        aria-label="Título"
        value={title}
        maxLength={240}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={saveTitle}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault()
            e.currentTarget.blur() // saves through onBlur
          } else if (e.key === "Escape" && title !== data.title) {
            e.preventDefault()
            e.stopPropagation() // cancels the edit; a second Esc closes the panel
            setTitle(data.title)
          }
        }}
        className="-mx-2 rounded-lg border border-transparent bg-transparent px-2 py-1 text-lg font-semibold leading-snug outline-none hover:border-border focus:border-accent focus:ring-3 focus:ring-accent/20"
      />

      <div className="grid gap-1.5">
        <span className="text-xs font-medium uppercase tracking-wide text-muted">Responsável</span>
        <AssigneePicker
          users={users}
          value={data.assigneeId}
          onPick={(assigneeId) => onPatch({ assigneeId })}
          className="justify-self-start"
          trigger={(p) => (
            <button
              type="button"
              {...p}
              className="flex h-9 items-center gap-2 rounded-lg border border-border px-2.5 text-sm hover:bg-surface-2"
            >
              {assignee ? <Avatar user={assignee} size={22} /> : <EmptyAvatar size={22} />}
              {assignee ? assignee.name : "Ninguém"}
            </button>
          )}
        />
      </div>

      <div className="grid gap-1.5">
        <span className="text-xs font-medium uppercase tracking-wide text-muted">Coluna</span>
        <div role="group" aria-label="Coluna" className="flex gap-1.5">
          {COLUMNS.map((c) => (
            <button
              key={c.status}
              type="button"
              aria-pressed={c.status === status}
              onClick={() => c.status !== status && onMove(c.status)}
              className={segment(c.status === status)}
            >
              {c.title}
            </button>
          ))}
        </div>
        {/* R15 R17a: the version it was stamped with, and the closed ones it was already completed in. */}
        {(status === "done" && data.versionName) || data.pastVersions.length > 0 ? (
          <p className="flex flex-wrap gap-x-3 text-xs text-muted">
            {status === "done" && data.versionName && <span>Versão {data.versionName}</span>}
            {data.pastVersions.length > 0 && <span>já concluída em {data.pastVersions.join(", ")}</span>}
          </p>
        ) : null}
      </div>

      <Optional
        label="Descrição"
        shown={data.description !== null || open.description}
        onShow={() => show("description")}
        onClear={() => clear("description", { description: null })}
      >
        <textarea
          aria-label="Descrição"
          defaultValue={data.description ?? ""}
          rows={5}
          autoFocus={data.description === null}
          maxLength={10_000}
          onBlur={(e) => {
            const next = e.target.value.trim() === "" ? null : e.target.value
            if (next !== data.description) onPatch({ description: next })
            else if (next === null) show("description", false)
          }}
          className={`${textareaClass} resize-y`}
        />
      </Optional>

      <Optional
        label="Prioridade"
        shown={data.priority !== null || open.priority}
        onShow={() => show("priority")}
        onClear={() => clear("priority", { priority: null })}
      >
        <div role="group" aria-label="Prioridade" className="flex gap-1.5">
          {PRIORITIES.map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={data.priority === p}
              onClick={() => onPatch({ priority: p })}
              className={segment(data.priority === p)}
            >
              {PRIORITY_LABEL[p]}
            </button>
          ))}
        </div>
      </Optional>

      <Optional
        label="Prazo"
        shown={data.dueDate !== null || open.dueDate}
        onShow={() => show("dueDate")}
        onClear={() => clear("dueDate", { dueDate: null })}
      >
        <input
          type="date"
          aria-label="Prazo"
          value={due}
          autoFocus={data.dueDate === null}
          onChange={(e) => {
            setDue(e.target.value)
            // The date input also reports years like 0002 while the person is still typing the year.
            if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value) && e.target.value >= "1900") {
              onPatch({ dueDate: e.target.value })
            }
          }}
          className="h-9 w-fit rounded-lg border border-border bg-surface px-3 text-sm outline-none focus:border-accent focus:ring-3 focus:ring-accent/20"
        />
      </Optional>

      <section aria-labelledby="history" className="grid gap-3">
        <h3 id="history" className="text-xs font-medium uppercase tracking-wide text-muted">
          Histórico
        </h3>
        <ol className="grid gap-2.5 text-sm">
          {data.transitions.map((t) => (
            <li key={`${t.at}-${t.to}`} className="flex flex-wrap items-baseline justify-between gap-x-3">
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
  )
}
