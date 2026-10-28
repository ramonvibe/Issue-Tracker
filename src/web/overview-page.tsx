import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { useState } from "react"
import { formatBusiness, formatDuration } from "../shared/format.ts"
import { api, unwrap } from "./api.ts"
import { chipClass, dueFormat, PRIORITY_CHIP, today } from "./board.tsx"
import { DurationTile, Tile } from "./metrics-page.tsx"
import { Avatar, EmptyAvatar, useUsers } from "./people.tsx"
import { PRIORITY_LABEL, STATUS_LABEL, type Status } from "./tasks.ts"
import { ErrorText, inputClass, Loader } from "./ui.tsx"

// shortcut: polling instead of a global SSE channel; add /api/events for all projects if this needs to be instant.
const POLL = { refetchInterval: 30_000, refetchOnMount: "always", refetchOnWindowFocus: true } as const

const business = (ms: number) => (ms > 0 ? formatBusiness(ms) : "—") // R30: no effort is "—", never 0

// R43 R44: "Todas as tasks" (/tasks) and "Minhas tasks" (/minhas, `mine`): dashboard, time per project and per task, then the list.
export function OverviewPage({ mine }: { mine: boolean }) {
  const query = mine ? { mine: "1" as const } : {}
  const overview = useQuery({
    queryKey: ["overview", mine],
    queryFn: () => unwrap(api.overview.$get({ query })),
    ...POLL,
  })
  const list = useQuery({
    queryKey: ["all-tasks", mine],
    queryFn: () => unwrap(api.tasks.$get({ query })),
    ...POLL,
  })
  const users = useUsers().data ?? []
  const [filter, setFilter] = useState("")

  const o = overview.data
  const groups = list.data
  const needle = filter.trim().toLowerCase().replace(/^#/, "")
  const shown = (groups ?? [])
    .map((g) => ({
      ...g,
      tasks: g.tasks.filter(
        (t) =>
          !needle ||
          t.title.toLowerCase().includes(needle) ||
          String(t.number) === needle ||
          t.tags.some((tag) => tag.includes(needle)),
      ),
    }))
    .filter((g) => g.tasks.length > 0)
  const maxProject = Math.max(0, ...(o?.projects.map((p) => p.effort) ?? []))
  const maxTask = Math.max(0, ...(o?.tasks.map((t) => t.effort) ?? []))
  const projectName = (id: number) => o?.projects.find((p) => p.id === id)?.name ?? "—"

  return (
    <main className="mx-auto grid max-w-5xl gap-6 px-4 py-8">
      <h1 className="animate-fade-up text-2xl font-semibold tracking-tight">
        {mine ? "Minhas tasks" : "Todas as tasks"}
      </h1>
      <ErrorText error={overview.error ?? list.error} />
      {!o || !groups ? (
        !(overview.error ?? list.error) && <Loader />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5 [&>:last-child]:col-span-2 lg:[&>:last-child]:col-span-1">
            <Tile label="WIP" value={String(o.totals.wip)} note="em Fazendo agora" />
            <Tile label="Concluídas" value={String(o.totals.done30)} note="nos últimos 30 dias" />
            <DurationTile
              label="Lead time"
              summary={o.totals.leadTime}
              format={formatDuration}
              note="tempo corrido"
            />
            <DurationTile
              label="Cycle time"
              summary={o.totals.cycleTime}
              format={formatBusiness}
              note="horário comercial"
            />
            <Tile label="Esforço total" value={business(o.totals.effort)} note="tempo útil em Fazendo" />
          </div>

          <section aria-labelledby="by-project" className="pane grid gap-3 rounded-2xl p-4">
            <h2 id="by-project" className="text-sm font-medium">
              Tempo por projeto
            </h2>
            <ul className="grid gap-3">
              {o.projects.map((p) => (
                <li
                  key={p.id}
                  data-project-effort={p.id}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_5.5rem_8.5rem]"
                >
                  <span className="order-1 min-w-0">
                    <Link
                      to="/p/$id"
                      params={{ id: String(p.id) }}
                      className="block truncate text-sm font-medium hover:text-accent"
                    >
                      {p.name}
                    </Link>
                    <span className="text-xs text-muted">
                      WIP {p.wip} · {p.done} {p.done === 1 ? "concluída" : "concluídas"}
                    </span>
                  </span>
                  <span className="order-2 text-right text-sm tabular-nums sm:order-3">
                    <span className="sr-only">Esforço: </span>
                    {business(p.effort)}
                  </span>
                  <Bar
                    value={p.effort}
                    max={maxProject}
                    className="order-3 col-span-2 sm:order-2 sm:col-span-1"
                  />
                  <span className="order-4 col-span-2 text-xs text-muted tabular-nums sm:col-span-1 sm:text-right">
                    mediana do cycle time{" "}
                    <strong className="font-medium text-text">{formatBusiness(p.cycleTime.median)}</strong>
                  </span>
                </li>
              ))}
              {o.projects.length === 0 && <li className="text-sm text-muted">—</li>}
            </ul>
          </section>

          <section aria-labelledby="by-task" className="pane grid gap-3 rounded-2xl p-4">
            <h2 id="by-task" className="text-sm font-medium">
              Tempo por task
            </h2>
            <ol className="grid gap-3">
              {o.tasks.map((t) => (
                <li
                  key={`${t.projectId}-${t.number}`}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1"
                >
                  <Link
                    to="/p/$id/t/$n"
                    params={{ id: String(t.projectId), n: String(t.number) }}
                    className="flex min-w-0 items-center gap-2 text-sm hover:text-accent"
                  >
                    <Dot status={t.status} />
                    <span className="truncate">
                      <span className="font-mono text-xs text-muted">#{t.number}</span> {t.title}
                      <span className="text-muted"> · {projectName(t.projectId)}</span>
                    </span>
                  </Link>
                  <span className="text-right text-sm tabular-nums">{business(t.effort)}</span>
                  <Bar value={t.effort} max={maxTask} className="col-span-2" />
                </li>
              ))}
              {o.tasks.length === 0 && <li className="text-sm text-muted">—</li>}
            </ol>
          </section>

          <div className="grid gap-4">
            <input
              aria-label="Filtrar tasks"
              placeholder="Filtrar… título, #tag ou #número"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              className={`${inputClass} h-10 rounded-xl px-4`}
            />
            {shown.map((g) => (
              <section
                key={g.project.id}
                aria-label={`Projeto ${g.project.name}`}
                data-project={g.project.id}
                className="pane grid gap-2 rounded-2xl p-3"
              >
                <header className="flex flex-wrap items-baseline justify-between gap-x-3 px-1">
                  <h2 className="text-base font-semibold">{g.project.name}</h2>
                  <span className="flex items-baseline gap-3 text-xs text-muted">
                    {g.tasks.length} {g.tasks.length === 1 ? "task" : "tasks"}
                    <Link
                      to="/p/$id"
                      params={{ id: String(g.project.id) }}
                      className="font-medium text-accent hover:underline"
                    >
                      Abrir board
                    </Link>
                  </span>
                </header>
                <ul className="grid gap-1.5">
                  {g.tasks.map((t) => {
                    const assignee = users.find((u) => u.id === t.assigneeId)
                    const overdue = t.dueDate !== null && t.status !== "done" && t.dueDate < today()
                    const [y, m, d] = (t.dueDate ?? "").split("-").map(Number)
                    return (
                      <li key={t.number}>
                        <Link
                          to="/p/$id/t/$n"
                          params={{ id: String(g.project.id), n: String(t.number) }}
                          data-row={`${g.project.id}-${t.number}`}
                          className="flex items-start gap-3 rounded-lg border border-border bg-surface px-3 py-2.5 hover:border-text/25 focus-visible:border-text/40"
                        >
                          <span className="w-8 shrink-0 pt-0.5 font-mono text-[0.7rem] text-muted">
                            #{t.number}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm leading-snug [overflow-wrap:anywhere]">
                              {t.title}
                            </span>
                            <span className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[0.7rem]">
                              <span
                                data-chip="status"
                                className="inline-flex items-center gap-1.5 rounded-md bg-surface-2 px-1.5 py-0.5 text-muted"
                              >
                                <Dot status={t.status} />
                                {STATUS_LABEL[t.status]}
                              </span>
                              {t.status === "done" && t.versionName && (
                                <span
                                  data-chip="version"
                                  className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-muted"
                                >
                                  {t.versionName}
                                </span>
                              )}
                              {t.priority && (
                                <span
                                  className={`rounded-md px-1.5 py-0.5 font-medium ${PRIORITY_CHIP[t.priority]}`}
                                >
                                  <span className="sr-only">Prioridade: </span>
                                  {PRIORITY_LABEL[t.priority]}
                                </span>
                              )}
                              {t.dueDate && (
                                <span
                                  className={`rounded-md px-1.5 py-0.5 font-medium ${overdue ? "bg-warning-bg text-warning" : "bg-surface-2 text-muted"}`}
                                >
                                  <span className="sr-only">Prazo{overdue ? " vencido" : ""}: </span>
                                  {dueFormat.format(new Date(y as number, (m as number) - 1, d))}
                                </span>
                              )}
                              {t.tags.map((tag) => (
                                <span key={tag} className={chipClass(false)}>
                                  #{tag}
                                </span>
                              ))}
                            </span>
                          </span>
                          <span title={assignee?.name} className="shrink-0">
                            {t.assigneeId === null ? (
                              <EmptyAvatar />
                            ) : (
                              <Avatar user={assignee ?? { id: t.assigneeId, name: "" }} />
                            )}
                          </span>
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              </section>
            ))}
            {shown.length === 0 && (
              <p className="text-sm text-muted">
                {needle
                  ? "Nenhuma task com esse filtro."
                  : mine
                    ? "Nenhuma task atribuída a você."
                    : "Nenhuma task ainda."}
              </p>
            )}
          </div>
        </>
      )}
    </main>
  )
}

function Dot({ status }: { status: Status }) {
  return (
    <span
      aria-hidden="true"
      className="size-2 shrink-0 rounded-full"
      style={{ background: `var(--st-${status})` }}
    />
  )
}

// One hue (--st-doing), proportional to the largest value, 4px rounded end. The value is printed beside it.
function Bar({ value, max, className = "" }: { value: number; max: number; className?: string }) {
  return (
    <div aria-hidden="true" className={`h-2 min-w-0 ${className}`}>
      <div
        className="h-full rounded-r-[4px] bg-[var(--st-doing)] transition-[width] duration-300"
        style={{ width: value > 0 && max > 0 ? `${Math.max(2, (value / max) * 100)}%` : 0 }}
      />
    </div>
  )
}
