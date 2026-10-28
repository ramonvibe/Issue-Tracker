import { eq, sql } from "drizzle-orm"
import { beforeEach, describe, expect, test } from "vitest"
import { createUser } from "./auth.ts"
import { createProject } from "./projects.ts"
import { taskGhosts, tasks, taskTransitions, versions } from "./schema.ts"
import { board, createTask, getTask, moveInput, moveTask, taskInput } from "./tasks.ts"
import { db } from "./test/db.ts"

let actor: { userId: number }
let projectId: number

beforeEach(async () => {
  const user = await createUser(db, {
    name: "Ana",
    email: "ana@example.com",
    password: "senha-segura-123",
    role: "admin",
  })
  actor = { userId: user.id }
  projectId = (await createProject(db, { name: "Plataforma" })).id
})

const create = (title: string) => createTask(db, projectId, taskInput.parse({ title }), actor)
const move = (
  number: number,
  status: "todo" | "doing" | "done",
  placement: { after?: number; before?: number } = {},
) => moveTask(db, projectId, number, moveInput.parse({ status, ...placement }), actor)
const column = async (status: "todo" | "doing" | "done") =>
  (await board(db, projectId)).columns[status].map((c) => c.number)
const transitions = (number: number) => getTask(db, projectId, number).then((t) => t.transitions)
const currentVersion = async () =>
  (
    await db.select().from(versions).where(eq(versions.projectId, projectId))
  )[0] as typeof versions.$inferSelect

describe("create", () => {
  test("R1 the title is trimmed and must have 1..240 characters", async () => {
    expect(taskInput.parse({ title: "  Corrigir login  " }).title).toBe("Corrigir login")
    expect(taskInput.safeParse({ title: "   " }).success).toBe(false)
    expect(taskInput.safeParse({ title: "x".repeat(241) }).success).toBe(false)
    expect(taskInput.safeParse({ title: "x".repeat(240) }).success).toBe(true)
    expect((await create("Corrigir login")).title).toBe("Corrigir login")
  })

  test("R1 the database also rejects a blank or oversized title", async () => {
    const row = { projectId, number: 99, position: "a0" }
    await expect(db.insert(tasks).values({ ...row, title: "   " })).rejects.toThrow()
    await expect(db.insert(tasks).values({ ...row, title: "x".repeat(241) })).rejects.toThrow()
  })

  test("R2 a new task is born in todo, on top, with a NULL -> todo transition at created_at", async () => {
    const first = await create("Primeira")
    const second = await create("Segunda")
    expect(second.status).toBe("todo")
    expect(await column("todo")).toEqual([2, 1])
    const [creation] = await transitions(1)
    expect(creation).toMatchObject({ from: null, to: "todo", actor: "Ana" })
    expect(creation?.at.getTime()).toBe(first.createdAt.getTime())
    expect(await db.select().from(taskTransitions)).toHaveLength(2)
  })

  test("R3 ten concurrent creations get distinct sequential numbers and positions", async () => {
    const created = await Promise.all(Array.from({ length: 10 }, (_, i) => create(`Task ${i}`)))
    expect(created.map((t) => t.number).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    expect(new Set(created.map((t) => t.position)).size).toBe(10)
  })

  test("R3 numbers are per project and never reused", async () => {
    const other = await createProject(db, { name: "Outro" })
    await create("A")
    await createTask(db, other.id, { title: "B" }, actor)
    expect((await createTask(db, other.id, { title: "C" }, actor)).number).toBe(2)
    await db.delete(tasks).where(eq(tasks.number, 1))
    expect((await create("D")).number).toBe(2)
  })
})

describe("move", () => {
  test("R10 any column goes to any column, including todo -> done", async () => {
    await create("A")
    expect(await move(1, "done")).toMatchObject({ status: "done" })
    expect(await move(1, "doing")).toMatchObject({ status: "doing" })
    expect(await move(1, "todo")).toMatchObject({ status: "todo" })
    expect(await move(1, "done")).toMatchObject({ status: "done" })
  })

  test("R12 a column change inserts a transition (from, to, actor, at) and reordering does not", async () => {
    await create("A")
    await create("B")
    await create("C") // todo: C B A
    const before = Date.now()
    await move(1, "doing")
    const [, moved] = await transitions(1)
    expect(moved).toMatchObject({ from: "todo", to: "doing", actor: "Ana" })
    expect(moved?.at.getTime()).toBeGreaterThanOrEqual(before - 1000)
    await move(2, "todo", { after: 3 }) // reorder inside todo: C B -> B stays, same neighbours
    await move(3, "todo", { after: 2 }) // C B -> B C
    expect(await column("todo")).toEqual([2, 3])
    expect(await transitions(2)).toHaveLength(1)
    expect(await transitions(3)).toHaveLength(1)
    expect(await transitions(1)).toHaveLength(2)
  })

  test("R11 without neighbours the task enters the top of the target column; neighbours are respected", async () => {
    for (const t of ["A", "B", "C"]) await create(t) // todo: 3 2 1
    await move(1, "doing")
    await move(2, "doing") // top: 2 1
    expect(await column("doing")).toEqual([2, 1])
    await move(3, "doing", { after: 2 }) // between 2 and 1
    expect(await column("doing")).toEqual([2, 3, 1])
    await move(2, "doing", { after: 1 }) // reorder to the bottom
    expect(await column("doing")).toEqual([3, 1, 2])
    await move(1, "doing", { before: 3 }) // reorder to the top
    expect(await column("doing")).toEqual([1, 3, 2])
  })

  test("a neighbour outside the target column is refused", async () => {
    await create("A")
    await create("B")
    await move(1, "doing")
    await expect(move(2, "doing", { after: 2 })).rejects.toMatchObject({ code: "invalid_position" })
    await expect(move(2, "todo", { after: 1 })).rejects.toMatchObject({ code: "invalid_position" })
    await expect(move(9, "doing")).rejects.toMatchObject({ code: "not_found" })
  })

  test("R15 entering done stamps the current version, from any column", async () => {
    await create("A")
    await create("B")
    const v1 = await currentVersion()
    await move(1, "done") // from todo
    await move(2, "doing")
    await move(2, "done") // from doing
    const rows = await db.select().from(tasks).orderBy(tasks.number)
    expect(rows.map((t) => t.versionId)).toEqual([v1.id, v1.id])
    expect((await board(db, projectId)).columns.done.map((c) => c.number).sort()).toEqual([1, 2])
  })

  test("R16 leaving done clears the version when it is the current one; coming back stamps again", async () => {
    await create("A")
    await move(1, "done")
    await move(1, "doing")
    expect((await db.select().from(tasks))[0]?.versionId).toBeNull()
    await move(1, "done")
    expect((await db.select().from(tasks))[0]?.versionId).toBe((await currentVersion()).id)
  })

  test("R17 R17a CA4 reopening a task of a closed version leaves a ghost there and clears its version", async () => {
    await create("A")
    await move(1, "done")
    const [doneAt] = (await transitions(1)).filter((t) => t.to === "done").map((t) => t.at)
    // Direct DB setup: close v1 and open v2 (versions.test.ts covers the real close).
    await db.update(versions).set({ closedAt: sql`now()` }).where(eq(versions.projectId, projectId))
    await db.insert(versions).values({ projectId, name: "v2" })
    const v1 = (await board(db, projectId)).versions.find((v) => v.name === "v1")?.id as number

    await move(1, "doing")
    const [task] = await db.select().from(tasks)
    expect(task).toMatchObject({ status: "doing", versionId: null })
    const [ghost] = await db.select().from(taskGhosts)
    expect(ghost).toMatchObject({ versionId: v1, completedAt: doneAt })

    // The closed version keeps showing it, as a ghost; the current Concluído does not.
    const old = await board(db, projectId, v1)
    expect(old.columns.done).toEqual([])
    expect(old.ghosts).toMatchObject([{ number: 1, title: "A", versionName: "v1" }])
    expect((await board(db, projectId)).ghosts).toEqual([])

    // Done again in v2: the card shows where it was done before.
    await move(1, "done")
    const now = await board(db, projectId)
    expect(now.columns.done).toMatchObject([{ number: 1, versionName: "v2", pastVersions: ["v1"] }])
    expect((await board(db, projectId, "all")).ghosts).toHaveLength(1)
    expect((await getTask(db, projectId, 1)).pastVersions).toEqual(["v1"])
  })

  test("R16 leaving done in the current version leaves no ghost", async () => {
    await create("A")
    await move(1, "done")
    await move(1, "todo")
    expect(await db.select().from(taskGhosts)).toEqual([])
  })

  test("R18 Concluído filtra por versão: atual por padrão, uma versão específica ou todas", async () => {
    await create("A")
    await move(1, "done")
    await db.update(versions).set({ closedAt: sql`now()` }).where(eq(versions.projectId, projectId))
    await db.insert(versions).values({ projectId, name: "v2" })
    await create("B")
    await move(2, "done")
    const v1 = (await board(db, projectId)).versions.find((v) => v.name === "v1")?.id as number
    expect(await column("done")).toEqual([2])
    expect((await board(db, projectId, v1)).columns.done.map((c) => c.number)).toEqual([1])
    expect((await board(db, projectId, "all")).columns.done.map((c) => c.number).sort()).toEqual([1, 2])
    await expect(board(db, projectId, 999_999)).rejects.toMatchObject({ status: 404 })
  })

  test("the CHECK constraint rejects done without a version and a version outside done", async () => {
    await create("A")
    const v1 = await currentVersion()
    await expect(db.update(tasks).set({ status: "done" })).rejects.toThrow()
    await expect(db.update(tasks).set({ versionId: v1.id })).rejects.toThrow()
    await db.update(tasks).set({ status: "done", versionId: v1.id })
  })

  test("concurrent moves into done and out of it leave consistent rows", async () => {
    for (const t of ["A", "B", "C", "D"]) await create(t)
    await Promise.all([1, 2, 3, 4].map((n) => move(n, "done")))
    await Promise.all([1, 2].map((n) => move(n, "doing")))
    const rows = await db.select().from(tasks).orderBy(tasks.number)
    expect(rows.map((t) => [t.status, t.versionId === null])).toEqual([
      ["doing", true],
      ["doing", true],
      ["done", false],
      ["done", false],
    ])
  })
})

describe("board", () => {
  test("archived tasks are excluded", async () => {
    await create("A")
    await create("B")
    await db.update(tasks).set({ archivedAt: sql`now()` }).where(eq(tasks.number, 1))
    expect(await column("todo")).toEqual([2])
  })

  test("returns the project, the open version and columns ordered by position", async () => {
    await create("A")
    await create("B")
    const result = await board(db, projectId)
    expect(result.project).toEqual({ id: projectId, name: "Plataforma", ghostsInMetrics: true })
    expect(result.version.name).toBe("v1")
    expect(result.columns.todo.map((c) => c.title)).toEqual(["B", "A"])
    await expect(board(db, 999_999)).rejects.toMatchObject({ code: "not_found" })
  })

  test("task detail lists the transition history in order", async () => {
    await create("A")
    await move(1, "doing")
    await move(1, "done")
    const task = await getTask(db, projectId, 1)
    expect(task.transitions.map((t) => [t.from, t.to])).toEqual([
      [null, "todo"],
      ["todo", "doing"],
      ["doing", "done"],
    ])
  })
})
