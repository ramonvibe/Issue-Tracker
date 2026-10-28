import { describe, expect, test } from "vitest"
import { type MetricsFilters, type MetricsTransition, metrics, summarize, weekOf } from "./metrics.ts"

const DAY = 86_400_000
const D0 = Date.parse("2026-10-05T12:00:00Z") // a Monday, 09:00 in São Paulo
const at = (days: number) => new Date(D0 + days * DAY)
const ANA = 1
const BOB = 2

// Fixture (spec CA8): v1 closed, v2 current.
// #1 ana: doing d1, done d3 in v1.          lead 3d, cycle 2d
// #2 bob: straight to done d1 in v1.        lead 1d, no cycle (R24)
// #3 ana: doing d2, done d4 in v1, reopened d10 (ghost in v1), done d12 in v2.
//         ghost: lead 4d, cycle 2d; current: lead 12d, cycle 10d
// #4 nobody, #5 bob: in doing (WIP).  #6 ana: done in v2 but archived (out of everything).
const tasks = [
  { id: 1, status: "done", versionId: 1, assigneeId: ANA, archived: false },
  { id: 2, status: "done", versionId: 1, assigneeId: BOB, archived: false },
  { id: 3, status: "done", versionId: 2, assigneeId: ANA, archived: false },
  { id: 4, status: "doing", versionId: null, assigneeId: null, archived: false },
  { id: 5, status: "doing", versionId: null, assigneeId: BOB, archived: false },
  { id: 6, status: "done", versionId: 2, assigneeId: ANA, archived: true },
] as const
const tr = (taskId: number, from: MetricsTransition["from"], to: MetricsTransition["to"], day: number) => ({
  taskId,
  from,
  to,
  at: at(day),
})
const transitions = [
  tr(1, null, "todo", 0),
  tr(1, "todo", "doing", 1),
  tr(1, "doing", "done", 3),
  tr(2, null, "todo", 0),
  tr(2, "todo", "done", 1),
  tr(3, null, "todo", 0),
  tr(3, "todo", "doing", 2),
  tr(3, "doing", "done", 4),
  tr(3, "done", "doing", 10),
  tr(3, "doing", "done", 12),
  tr(4, null, "todo", 0),
  tr(4, "todo", "doing", 5),
  tr(5, null, "todo", 0),
  tr(5, "todo", "doing", 6),
  tr(6, null, "todo", 0),
  tr(6, "todo", "done", 11),
]
const ghosts = [{ taskId: 3, versionId: 1, completedAt: at(4) }]
const versions = [
  { id: 1, name: "v1" },
  { id: 2, name: "v2" },
]
const run = (filters: Partial<MetricsFilters> = {}) =>
  metrics({
    tasks: tasks.map((t) => ({ ...t })),
    transitions,
    ghosts,
    versions,
    filters: { version: "all", person: "all", ghosts: true, ...filters },
    now: at(13),
  })

describe("métricas", () => {
  test("R23 R24 R25 lead e cycle time com fantasmas, sem filtro", () => {
    const m = run()
    expect(m.leadTime).toEqual({ median: 3.5 * DAY, p85: 12 * DAY, count: 4 })
    expect(m.cycleTime).toEqual({ median: 2 * DAY, p85: 10 * DAY, count: 3 })
  })

  test("R17b sem fantasmas, a conclusão antiga de #3 sai das métricas", () => {
    const m = run({ ghosts: false })
    expect(m.leadTime).toEqual({ median: 3 * DAY, p85: 12 * DAY, count: 3 })
    expect(m.perVersion).toEqual([
      { versionId: 1, name: "v1", count: 2 },
      { versionId: 2, name: "v2", count: 1 },
    ])
  })

  test("R28 concluídas por versão contam fantasmas e ignoram tasks enterradas", () => {
    expect(run().perVersion).toEqual([
      { versionId: 1, name: "v1", count: 3 },
      { versionId: 2, name: "v2", count: 1 },
    ])
  })

  test("R29 filtro de versão e pessoa combinados", () => {
    const m = run({ version: 1, person: ANA })
    expect(m.leadTime).toEqual({ median: 3.5 * DAY, p85: 4 * DAY, count: 2 })
    expect(m.cycleTime).toEqual({ median: 2 * DAY, p85: 2 * DAY, count: 2 })
    expect(m.wip).toBe(0)
  })

  test("R27 WIP ignora o filtro de versão e respeita o de pessoa", () => {
    expect(run().wip).toBe(2)
    expect(run({ version: 1 }).wip).toBe(2)
    expect(run({ person: BOB }).wip).toBe(1)
  })

  test("R29 R30 'Sem responsável' sem conclusões não vira zero", () => {
    const m = run({ person: "none" })
    expect(m.wip).toBe(1)
    expect(m.leadTime).toEqual({ median: null, p85: null, count: 0 })
    expect(m.cycleTime.median).toBeNull()
  })

  test("R26 throughput nas últimas 12 semanas ISO", () => {
    const { throughput } = run()
    expect(throughput).toHaveLength(12)
    expect(throughput.at(-1)).toEqual({ week: "2026-10-12", count: 1 })
    expect(throughput.at(-2)).toEqual({ week: "2026-10-05", count: 3 })
    expect(throughput.slice(0, -2).every((w) => w.count === 0)).toBe(true)
    expect(run({ version: 2 }).throughput.at(-2)?.count).toBe(0)
  })

  test("R26 a semana segue o fuso de São Paulo", () => {
    // Monday 02:00 UTC is still Sunday 23:00 in São Paulo.
    expect(weekOf(Date.parse("2026-10-12T02:00:00Z"))).toBe("2026-10-05")
    expect(weekOf(Date.parse("2026-10-12T03:00:00Z"))).toBe("2026-10-12")
  })

  test("R25 mediana e p85 nearest-rank", () => {
    expect(summarize([5])).toEqual({ median: 5, p85: 5, count: 1 })
    expect(summarize([4, 1, 3, 2])).toEqual({ median: 2.5, p85: 4, count: 4 })
    expect(summarize(Array.from({ length: 20 }, (_, i) => i + 1)).p85).toBe(17)
  })
})
