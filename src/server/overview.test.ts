import { and, asc, eq } from "drizzle-orm"
import { describe, expect, test } from "vitest"
import { createApp } from "./app.ts"
import { tasks, taskTransitions } from "./schema.ts"
import { db } from "./test/db.ts"

const H = 3_600_000
const password = "senha-segura-123"

function client() {
  const app = createApp({ db, secureCookies: false })
  let cookie = ""
  const request = async (method: string, path: string, body?: unknown) => {
    const res = await app.request(path, {
      method,
      headers: { "content-type": "application/json", cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const setCookie = res.headers.get("set-cookie")
    if (setCookie) cookie = setCookie.split(";")[0] ?? ""
    return res
  }
  return { request }
}

// Ana (admin) and Bruno, two projects: "Beta" created first so that name order differs from creation order.
async function setup() {
  const ana = client()
  await ana.request("POST", "/api/setup", { name: "Ana", email: "ana@example.com", password })
  const bruno = client()
  const { token } = await (await ana.request("POST", "/api/invites")).json()
  await bruno.request("POST", `/api/invites/${token}`, {
    name: "Bruno",
    email: "bruno@example.com",
    password,
  })
  const beta = (await (await ana.request("POST", "/api/projects", { name: "Beta" })).json()).id as number
  const alfa = (await (await ana.request("POST", "/api/projects", { name: "Alfa" })).json()).id as number
  const create = async (project: number, title: string) =>
    (await (await ana.request("POST", `/api/projects/${project}/tasks`, { title })).json()).number as number
  const move = (project: number, n: number, status: string) =>
    ana.request("POST", `/api/projects/${project}/tasks/${n}/move`, { status })
  return { ana, bruno, beta, alfa, create, move }
}

// Rewrites the history of one task: created 1 h before `from`, entered Fazendo at `from`, left it at `to`.
async function stint(project: number, number: number, from: string, to: string) {
  const [task] = await db
    .select({ id: tasks.id })
    .from(tasks)
    .where(and(eq(tasks.projectId, project), eq(tasks.number, number)))
  const trs = await db
    .select()
    .from(taskTransitions)
    .where(eq(taskTransitions.taskId, task?.id ?? 0))
    .orderBy(asc(taskTransitions.id))
  const start = new Date(from).getTime()
  const times = [start - H, start, new Date(to).getTime()]
  for (const [i, t] of trs.entries()) {
    await db
      .update(taskTransitions)
      .set({ at: new Date(times[i] ?? start) })
      .where(eq(taskTransitions.id, t.id))
  }
}

describe("tasks overview", () => {
  test("R43 /api/tasks groups by project name; Fazendo, A fazer, Concluído; archived out; done only in the current version", async () => {
    const { ana, beta, alfa, create, move } = await setup()
    const old = await create(beta, "Velha #x")
    await move(beta, old, "done")
    await ana.request("POST", `/api/projects/${beta}/versions/close`, { name: "v2" })
    await create(beta, "Fila A")
    const doing = await create(beta, "Em curso @ana")
    await move(beta, doing, "doing")
    const done = await create(beta, "Entregue")
    await move(beta, done, "done")
    const buried = await create(beta, "Enterrada")
    await ana.request("POST", `/api/projects/${beta}/tasks/${buried}/archive`)
    await create(alfa, "Outra")

    const res = await ana.request("GET", "/api/tasks")
    expect(res.status).toBe(200)
    const groups = await res.json()
    expect(groups.map((g: { project: { name: string } }) => g.project.name)).toEqual(["Alfa", "Beta"])
    expect(groups[1].tasks.map((t: { title: string; status: string }) => [t.title, t.status])).toEqual([
      ["Em curso", "doing"],
      ["Fila A", "todo"],
      ["Entregue", "done"],
    ])
    expect(groups[1].tasks[0]).toMatchObject({
      number: 3,
      tags: [],
      priority: null,
      dueDate: null,
      versionName: null,
    })
    expect(groups[1].tasks[2].versionName).toBe("v2")
  })

  test("R43 ?mine=1 keeps only my tasks and drops projects where I have none", async () => {
    const { ana, bruno, beta, alfa, create } = await setup()
    await create(beta, "Minha @ana")
    await create(beta, "Dele @bruno")
    await create(alfa, "Só dele @bruno")
    const mine = await (await ana.request("GET", "/api/tasks?mine=1")).json()
    expect(mine.map((g: { project: { name: string } }) => g.project.name)).toEqual(["Beta"])
    expect(mine[0].tasks.map((t: { title: string }) => t.title)).toEqual(["Minha"])
    const his = await (await bruno.request("GET", "/api/tasks?mine=1")).json()
    expect(his.map((g: { project: { name: string } }) => g.project.name)).toEqual(["Alfa", "Beta"])
    expect((await ana.request("GET", "/api/tasks?mine=2")).status).toBe(422)
  })

  test("R43 R44 both endpoints need a session", async () => {
    const guest = client()
    expect((await guest.request("GET", "/api/tasks")).status).toBe(401)
    expect((await guest.request("GET", "/api/overview")).status).toBe(401)
  })

  test("R44 R45 /api/overview orders projects by effort and ranks tasks; effort is business time in Fazendo", async () => {
    const { ana, beta, alfa, create, move } = await setup()
    // Beta: Mon 5 Oct 09:00 → Wed 7 Oct 12:00 (São Paulo) = 9h + 9h30 + 3h30 = 22h. Alfa: 1h on Mon 5 Oct.
    const big = await create(beta, "Grande @ana")
    await move(beta, big, "doing")
    await move(beta, big, "done")
    await stint(beta, big, "2026-10-05T12:00:00Z", "2026-10-07T15:00:00Z")
    const small = await create(alfa, "Pequena @ana")
    await move(alfa, small, "doing")
    await move(alfa, small, "done")
    await stint(alfa, small, "2026-10-05T12:00:00Z", "2026-10-05T13:00:00Z")
    const never = await create(alfa, "Nunca em Fazendo")
    await move(alfa, never, "done")

    const o = await (await ana.request("GET", "/api/overview")).json()
    expect(o.projects.map((p: { name: string }) => p.name)).toEqual(["Beta", "Alfa"])
    expect(o.projects.map((p: { effort: number }) => p.effort / H)).toEqual([22, 1])
    expect(o.projects[0]).toMatchObject({ done: 1, wip: 0 })
    expect(o.totals.effort).toBe(23 * H)
    expect(o.totals.cycleTime.median).toBe(11.5 * H) // median of 22h and 1h; the task that skipped Fazendo is out
    // "Nunca em Fazendo" has no effort, so it is not ranked; the rest is in decreasing order.
    expect(o.tasks.map((t: { title: string; effort: number }) => [t.title, t.effort / H])).toEqual([
      ["Grande", 22],
      ["Pequena", 1],
    ])
    expect(o.tasks[0]).toMatchObject({ projectId: beta, number: big, status: "done" })
  })

  test("R44 ?mine=1 filters the dashboard to my tasks and projects", async () => {
    const { ana, beta, alfa, create, move } = await setup()
    const mineTask = await create(beta, "Minha @ana")
    await move(beta, mineTask, "doing")
    await move(beta, mineTask, "todo")
    await stint(beta, mineTask, "2026-10-05T12:00:00Z", "2026-10-05T14:00:00Z")
    const other = await create(alfa, "Dele @ana")
    await ana.request("PATCH", `/api/projects/${alfa}/tasks/${other}`, { assigneeId: null })
    await move(alfa, other, "doing")
    await move(alfa, other, "todo")
    await stint(alfa, other, "2026-10-05T12:00:00Z", "2026-10-05T16:00:00Z")

    const all = await (await ana.request("GET", "/api/overview")).json()
    expect(all.projects.map((p: { name: string }) => p.name)).toEqual(["Alfa", "Beta"])
    const mine = await (await ana.request("GET", "/api/overview?mine=1")).json()
    expect(mine.projects.map((p: { name: string }) => p.name)).toEqual(["Beta"])
    expect(mine.totals.effort).toBe(2 * H)
    expect(mine.tasks.map((t: { title: string }) => t.title)).toEqual(["Minha"])
  })

  test("R45 empty overview: no durations, nothing to rank", async () => {
    const { ana } = await setup()
    const o = await (await ana.request("GET", "/api/overview?mine=1")).json()
    expect(o).toMatchObject({
      projects: [],
      tasks: [],
      totals: { effort: 0, wip: 0, leadTime: { median: null } },
    })
  })
})
