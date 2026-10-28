// Pure metrics (spec R23–R30): everything is derived from the column history, nothing from the clock
// except `now`, which only anchors the throughput weeks.

export type Status = "todo" | "doing" | "done"
export type MetricsTask = {
  id: number
  status: Status
  versionId: number | null
  assigneeId: number | null
  archived: boolean
}
export type MetricsTransition = { taskId: number; from: Status | null; to: Status; at: Date }
export type MetricsGhost = { taskId: number; versionId: number; completedAt: Date }
export type MetricsVersion = { id: number; name: string }
export type MetricsFilters = {
  version: number | "all"
  person: number | "none" | "all"
  ghosts: boolean
}
export type Summary = { median: number | null; p85: number | null; count: number }

const DAY = 86_400_000
const TIME_ZONE = "America/Sao_Paulo"
const WEEKS = 12

// A "conclusão": a task in done now, or a ghost left in a closed version (spec §4 Métricas).
type Completion = {
  task: MetricsTask
  versionId: number
  finished: number
  created: number
  started?: number
}

export function summarize(values: number[]): Summary {
  if (!values.length) return { median: null, p85: null, count: 0 }
  const sorted = [...values].sort((a, b) => a - b)
  const mid = sorted.length / 2
  const median = Number.isInteger(mid)
    ? ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2
    : (sorted[Math.floor(mid)] as number)
  // Nearest-rank: the smallest value with at least 85% of the sample at or below it.
  const p85 = sorted[Math.ceil(0.85 * sorted.length) - 1] as number
  return { median, p85, count: sorted.length }
}

// "en-CA" formats as YYYY-MM-DD, i.e. the calendar date in São Paulo.
const localDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
})

// Monday of the ISO week of `at`, as a São Paulo calendar date (YYYY-MM-DD).
export function weekOf(at: number) {
  const day = Date.parse(localDate.format(at))
  return new Date(day - ((new Date(day).getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10)
}

export function metrics(input: {
  tasks: MetricsTask[]
  transitions: MetricsTransition[]
  ghosts: MetricsGhost[]
  versions: MetricsVersion[]
  filters: MetricsFilters
  now: Date
}) {
  const { filters } = input
  const live = input.tasks.filter((t) => !t.archived)
  const byPerson = live.filter((t) =>
    filters.person === "all"
      ? true
      : filters.person === "none"
        ? t.assigneeId === null
        : t.assigneeId === filters.person,
  )

  const history = new Map<number, MetricsTransition[]>()
  for (const tr of [...input.transitions].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    const list = history.get(tr.taskId) ?? []
    list.push(tr)
    history.set(tr.taskId, list)
  }
  const ghostsOf = new Map<number, MetricsGhost[]>()
  if (filters.ghosts)
    for (const g of input.ghosts) ghostsOf.set(g.taskId, [...(ghostsOf.get(g.taskId) ?? []), g])

  const completions: Completion[] = []
  for (const task of byPerson) {
    const trs = history.get(task.id) ?? []
    const created = trs.find((t) => t.from === null)?.at.getTime()
    if (created === undefined) continue
    const firstDoingBefore = (limit: number) =>
      trs.find((t) => t.to === "doing" && t.at.getTime() <= limit)?.at.getTime()
    if (task.status === "done" && task.versionId !== null) {
      const finished = trs.findLast((t) => t.to === "done")?.at.getTime()
      if (finished !== undefined)
        completions.push({
          task,
          versionId: task.versionId,
          created,
          finished,
          started: firstDoingBefore(finished),
        })
    }
    for (const g of ghostsOf.get(task.id) ?? []) {
      const finished = g.completedAt.getTime()
      completions.push({
        task,
        versionId: g.versionId,
        created,
        finished,
        started: firstDoingBefore(finished),
      })
    }
  }

  const inVersion = completions.filter((c) => filters.version === "all" || c.versionId === filters.version)

  const thisWeek = Date.parse(weekOf(input.now.getTime()))
  const weeks = Array.from({ length: WEEKS }, (_, i) => new Date(thisWeek - (WEEKS - 1 - i) * 7 * DAY))
  const perWeek = new Map(weeks.map((w) => [w.toISOString().slice(0, 10), 0]))
  for (const c of inVersion) {
    const key = weekOf(c.finished)
    if (perWeek.has(key)) perWeek.set(key, (perWeek.get(key) as number) + 1)
  }

  return {
    // R27: work in progress has no version, so only the person filter applies.
    wip: byPerson.filter((t) => t.status === "doing").length,
    leadTime: summarize(inVersion.map((c) => c.finished - c.created)),
    // R24: tasks that never went through Fazendo stay out of cycle time.
    cycleTime: summarize(inVersion.flatMap((c) => (c.started === undefined ? [] : [c.finished - c.started]))),
    throughput: [...perWeek].map(([week, count]) => ({ week, count })),
    // R28: one bar per version, in opening order; the version filter would make this a single bar, so it is ignored.
    perVersion: input.versions.map((v) => ({
      versionId: v.id,
      name: v.name,
      count: completions.filter((c) => c.versionId === v.id).length,
    })),
  }
}
