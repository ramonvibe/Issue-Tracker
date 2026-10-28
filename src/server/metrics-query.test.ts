import { eq } from "drizzle-orm"
import { beforeEach, describe, expect, test } from "vitest"
import { createUser } from "./auth.ts"
import { metricsQuery, projectMetrics } from "./metrics-query.ts"
import { createProject, updateProject } from "./projects.ts"
import { tasks } from "./schema.ts"
import { createTask, moveInput, moveTask, taskInput } from "./tasks.ts"
import { db } from "./test/db.ts"
import { closeInput, closeVersion } from "./versions.ts"

let projectId: number
let actor: { userId: number }
let ana: number
let bob: number

// History built with the real domain functions:
//   #1 ana, #2 bob, #3 ana: all done in v1.  #4 nobody: in doing.
//   v1 closed -> v2.  #3 reopened (ghost in v1), done again in v2.
beforeEach(async () => {
  const mk = (name: string, role: "admin" | "member") =>
    createUser(db, { name, email: `${name.toLowerCase()}@example.com`, password: "senha-segura-123", role })
  ana = (await mk("Ana", "admin")).id
  bob = (await mk("Bob", "member")).id
  actor = { userId: ana }
  projectId = (await createProject(db, { name: "Plataforma" })).id
  const create = async (title: string, assigneeId?: number) => {
    const t = await createTask(db, projectId, taskInput.parse({ title }), actor)
    if (assigneeId) await db.update(tasks).set({ assigneeId }).where(eq(tasks.id, t.id))
    return t.number
  }
  const move = (n: number, status: "todo" | "doing" | "done") =>
    moveTask(db, projectId, n, moveInput.parse({ status }), actor)
  const [t1, t2, t3, t4] = [
    await create("Um", ana),
    await create("Dois", bob),
    await create("Três", ana),
    await create("Quatro"),
  ] as [number, number, number, number]
  await move(t1, "doing")
  await move(t1, "done")
  await move(t2, "done")
  await move(t3, "doing")
  await move(t3, "done")
  await move(t4, "doing")
  await closeVersion(db, projectId, closeInput.parse({}))
  await move(t3, "doing")
  await move(t3, "done")
})

const query = (q: Record<string, unknown>) => projectMetrics(db, projectId, metricsQuery.parse(q))
const counts = (m: Awaited<ReturnType<typeof query>>) => m.perVersion.map((v) => `${v.name}=${v.count}`)
const weekly = (m: Awaited<ReturnType<typeof query>>) => m.throughput.reduce((sum, w) => sum + w.count, 0)

describe("projectMetrics", () => {
  test("R27 WIP is the tasks in doing now, whatever the version", async () => {
    expect((await query({})).wip).toBe(1)
    expect((await query({ v: "all" })).wip).toBe(1)
  })

  test("R29 the version filter defaults to the current version", async () => {
    const m = await query({})
    const current = m.versions.find((v) => v.current)
    expect(m.filters.version).toBe(current?.id)
    expect(current?.name).toBe("v2")
    expect(m.leadTime.count).toBe(1) // only #3, finished in v2
    expect(weekly(m)).toBe(1)
  })

  test("R17b R28 ghosts count as completions of their old version while ghosts_in_metrics is true", async () => {
    const m = await query({ v: "all" })
    expect(counts(m)).toEqual(["v1=3", "v2=1"]) // #1, #2 and the ghost of #3 in v1
    expect(m.leadTime.count).toBe(4)
    expect(weekly(m)).toBe(4)
    const v1 = m.versions.find((v) => v.name === "v1")?.id as number
    expect((await query({ v: v1 })).leadTime.count).toBe(3)
  })

  test("R17b removing ghosts from the metrics drops them from every figure", async () => {
    await updateProject(db, projectId, { ghostsInMetrics: false })
    const m = await query({ v: "all" })
    expect(m.ghostsInMetrics).toBe(false)
    expect(counts(m)).toEqual(["v1=2", "v2=1"])
    expect(m.leadTime.count).toBe(3)
  })

  test("R29 person filter: one person, and 'none' for tasks without owner", async () => {
    const ofAna = await query({ v: "all", p: String(ana) })
    expect(counts(ofAna)).toEqual(["v1=2", "v2=1"]) // #1 and the ghost of #3; #3 now
    expect(ofAna.wip).toBe(0)
    const nobody = await query({ v: "all", p: "none" })
    expect(nobody.wip).toBe(1) // #4
    expect(counts(nobody)).toEqual(["v1=0", "v2=0"])
    expect(nobody.leadTime).toEqual({ median: null, p85: null, count: 0 }) // R30: rendered as "—"
    expect((await query({ v: "all", p: String(bob) })).wip).toBe(0)
  })

  test("unknown version is a 404", async () => {
    await expect(query({ v: "9999" })).rejects.toMatchObject({ status: 404 })
  })
})
