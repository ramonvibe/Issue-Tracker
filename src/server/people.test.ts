import { eq } from "drizzle-orm"
import { describe, expect, test } from "vitest"
import { createApp } from "./app.ts"
import { createUser } from "./auth.ts"
import { listenerCount, subscribe } from "./events.ts"
import { invites, tasks, taskTransitions, users } from "./schema.ts"
import { db } from "./test/db.ts"

const admin = { name: "Ana", email: "ana@example.com", password: "senha-segura-123" }

function client() {
  const app = createApp({ db, secureCookies: false })
  let cookie = ""
  const request = async (
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) => {
    const res = await app.request(path, {
      method,
      headers: { "content-type": "application/json", cookie, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const setCookie = res.headers.get("set-cookie")
    if (setCookie) cookie = setCookie.split(";")[0] ?? ""
    return res
  }
  return { request }
}
type Client = ReturnType<typeof client>

// An admin (Ana, handle "ana") with a project.
async function setup() {
  const a = client()
  await a.request("POST", "/api/setup", admin)
  const project = await (await a.request("POST", "/api/projects", { name: "Plataforma" })).json()
  const base = `/api/projects/${project.id}`
  return { a, project, base }
}
const invite = async (a: Client) =>
  ((await (await a.request("POST", "/api/invites")).json()) as { token: string }).token
const join = async (a: Client, name: string, email = `${name.toLowerCase()}@example.com`) => {
  const member = client()
  const res = await member.request("POST", `/api/invites/${await invite(a)}`, {
    name,
    email,
    password: "senha-segura-123",
  })
  expect(res.status).toBe(204)
  return member
}

describe("mentions", () => {
  test("R6 CA5 'Ajustar CSS @ANA @fulano' keeps the unknown mention and assigns Ana", async () => {
    const { a, base } = await setup()
    const res = await a.request("POST", `${base}/tasks`, { title: "Ajustar CSS @ANA @fulano" })
    expect(res.status).toBe(201)
    const [ana] = await db.select().from(users).where(eq(users.handle, "ana"))
    expect(await res.json()).toMatchObject({ title: "Ajustar CSS @fulano", assigneeId: ana?.id })
  })

  test("R6 the last valid mention wins and an unknown one is plain text", async () => {
    const { a, base } = await setup()
    await join(a, "Bruno")
    const task = await (await a.request("POST", `${base}/tasks`, { title: "@ana Revisar @bruno" })).json()
    const [bruno] = await db.select().from(users).where(eq(users.handle, "bruno"))
    expect(task).toMatchObject({ title: "Revisar", assigneeId: bruno?.id })
    const plain = await (await a.request("POST", `${base}/tasks`, { title: "Falar com @fulano" })).json()
    expect(plain).toMatchObject({ title: "Falar com @fulano", assigneeId: null })
  })

  test("R1 a title made only of mentions is refused with 422, and nothing is created", async () => {
    const { a, base } = await setup()
    const res = await a.request("POST", `${base}/tasks`, { title: "@ana" })
    expect(res.status).toBe(422)
    expect((await (await a.request("GET", `${base}/board`)).json()).columns.todo).toEqual([])
    // The project counter was not burned either.
    expect((await (await a.request("POST", `${base}/tasks`, { title: "ok" })).json()).number).toBe(1)
  })
})

describe("assignment and optional fields", () => {
  test("R5 R8 PATCH assigns, reassigns and unassigns; unknown people are refused", async () => {
    const { a, base } = await setup()
    await a.request("POST", `${base}/tasks`, { title: "Task" })
    const users = (await (await a.request("GET", "/api/users")).json()) as { id: number; handle: string }[]
    const me = users[0]?.id
    const patch = (body: unknown) => a.request("PATCH", `${base}/tasks/1`, body)
    expect(await (await patch({ assigneeId: me })).json()).toMatchObject({ assigneeId: me })
    expect((await (await a.request("GET", `${base}/board`)).json()).columns.todo[0].assigneeId).toBe(me)
    expect(await (await patch({ assigneeId: null })).json()).toMatchObject({ assigneeId: null })
    expect((await patch({ assigneeId: 9999 })).status).toBe(422)
    expect((await a.request("PATCH", `${base}/tasks/7`, { title: "x" })).status).toBe(404)
  })

  test("R9 optional fields start empty, can be set and cleared, and are validated", async () => {
    const { a, base } = await setup()
    await a.request("POST", `${base}/tasks`, { title: "Task" })
    const fresh = await (await a.request("GET", `${base}/tasks/1`)).json()
    expect(fresh).toMatchObject({ description: null, priority: null, dueDate: null, assigneeId: null })

    const patch = (body: unknown) => a.request("PATCH", `${base}/tasks/1`, body)
    expect(
      await (
        await patch({ title: " Novo ", description: "Detalhes", priority: "high", dueDate: "2026-11-02" })
      ).json(),
    ).toMatchObject({ title: "Novo", description: "Detalhes", priority: "high", dueDate: "2026-11-02" })
    const card = (await (await a.request("GET", `${base}/board`)).json()).columns.todo[0]
    expect(card).toMatchObject({ title: "Novo", priority: "high", dueDate: "2026-11-02" })

    expect(await (await patch({ description: "   ", priority: null, dueDate: null })).json()).toMatchObject({
      description: null,
      priority: null,
      dueDate: null,
    })
    for (const bad of [
      { priority: "urgent" },
      { dueDate: "02/11/2026" },
      { dueDate: "2026-02-30" },
      { title: "  " },
    ]) {
      expect((await patch(bad)).status).toBe(422)
    }
  })
})

describe("invites", () => {
  test("R34 only admins create invites; a member gets 403", async () => {
    const { a } = await setup()
    const member = await join(a, "Bruno")
    expect((await member.request("POST", "/api/invites")).status).toBe(403)
    expect((await client().request("POST", "/api/invites")).status).toBe(401)
  })

  test("R34 accepting creates a member with a handle from the first name, logs in, and burns the invite", async () => {
    const { a } = await setup()
    const token = await invite(a)
    const [stored] = await db.select().from(invites)
    expect(stored?.tokenHash).not.toBe(token) // only the hash is stored
    const joined = client()
    const ok = await joined.request("POST", `/api/invites/${token}`, {
      name: "Bruno Costa",
      email: "bruno@example.com",
      password: "senha-segura-123",
    })
    expect(ok.status).toBe(204)
    expect(await (await joined.request("GET", "/api/me")).json()).toMatchObject({
      handle: "bruno",
      role: "member",
    })
    expect((await a.request("GET", "/api/users")).status).toBe(200)

    const reuse = await client().request("POST", `/api/invites/${token}`, {
      name: "Outro",
      email: "outro@example.com",
      password: "senha-segura-123",
    })
    expect(reuse.status).toBe(410)
    expect((await client().request("GET", `/api/invites/${token}`)).status).toBe(410)
  })

  test("R34 an expired invite is refused, an unknown one too", async () => {
    const { a } = await setup()
    const token = await invite(a)
    await db.update(invites).set({ expiresAt: new Date(Date.now() - 1000) })
    const body = { name: "Bruno", email: "bruno@example.com", password: "senha-segura-123" }
    const res = await client().request("POST", `/api/invites/${token}`, body)
    expect(res.status).toBe(410)
    expect((await res.json()).error.message).toMatch(/expirou/)
    expect((await client().request("POST", "/api/invites/nope", body)).status).toBe(410)
    expect(await db.select().from(users)).toHaveLength(1)
  })

  test("R34 a failed signup (taken email, short password) leaves the invite usable", async () => {
    const { a } = await setup()
    const token = await invite(a)
    const post = (body: object) => client().request("POST", `/api/invites/${token}`, body)
    expect((await post({ name: "B", email: admin.email, password: "senha-segura-123" })).status).toBe(409)
    expect((await post({ name: "B", email: "b@example.com", password: "curta" })).status).toBe(422)
    expect((await post({ name: "B", email: "b@example.com", password: "senha-segura-123" })).status).toBe(204)
  })
})

describe("graveyard", () => {
  test("R36 R37 R38 bury hides the task, resurrect returns it on top of its column, delete removes it for good", async () => {
    const { a, base } = await setup()
    for (const title of ["Um", "Dois", "Tres"]) await a.request("POST", `${base}/tasks`, { title })
    await a.request("POST", `${base}/tasks/1/move`, { status: "doing" })
    const column = async (s: string) =>
      ((await (await a.request("GET", `${base}/board`)).json()).columns[s] as { number: number }[]).map(
        (c) => c.number,
      )

    expect((await a.request("POST", `${base}/tasks/1/archive`)).status).toBe(204)
    expect(await column("doing")).toEqual([])
    const board = await (await a.request("GET", `${base}/board`)).json()
    expect(board.archivedCount).toBe(1)
    await a.request("POST", `${base}/tasks/3/archive`)
    const buried = (await (await a.request("GET", `${base}/graveyard`)).json()) as {
      number: number
      status: string
    }[]
    expect(buried.map((t) => t.number)).toEqual([3, 1]) // newest first
    expect(buried[1]?.status).toBe("doing")

    // Deleting something that is not buried is refused.
    expect((await a.request("DELETE", `${base}/tasks/2`)).status).toBe(409)

    await a.request("POST", `${base}/tasks/1/restore`)
    expect(await column("doing")).toEqual([1])
    await a.request("POST", `${base}/tasks/3/restore`)
    expect(await column("todo")).toEqual([3, 2]) // on top

    await a.request("POST", `${base}/tasks/1/archive`)
    expect((await a.request("DELETE", `${base}/tasks/1`)).status).toBe(204)
    expect((await a.request("GET", `${base}/tasks/1`)).status).toBe(404)
    expect(await (await a.request("GET", `${base}/graveyard`)).json()).toEqual([])
  })

  test("R36 R38 burying and restoring write no transition; deleting cascades the task's history", async () => {
    const { a, base } = await setup()
    await a.request("POST", `${base}/tasks`, { title: "Um" })
    await a.request("POST", `${base}/tasks/1/move`, { status: "doing" })
    expect(await db.select().from(taskTransitions)).toHaveLength(2)
    await a.request("POST", `${base}/tasks/1/archive`)
    await a.request("POST", `${base}/tasks/1/restore`)
    await a.request("POST", `${base}/tasks/1/archive`)
    expect(await db.select().from(taskTransitions)).toHaveLength(2)
    await a.request("DELETE", `${base}/tasks/1`)
    expect(await db.select().from(taskTransitions)).toHaveLength(0)
    expect(await db.select().from(tasks)).toHaveLength(0)
  })
})

describe("settings and profile", () => {
  test("R39 rename and the ghosts flag persist and show up on the board", async () => {
    const { a, project, base } = await setup()
    const res = await a.request("PATCH", `/api/projects/${project.id}`, {
      name: " Nova ",
      ghostsInMetrics: false,
    })
    expect(await res.json()).toEqual({ id: project.id, name: "Nova", ghostsInMetrics: false })
    expect((await (await a.request("GET", `${base}/board`)).json()).project).toMatchObject({
      name: "Nova",
      ghostsInMetrics: false,
    })
    expect((await a.request("PATCH", `/api/projects/${project.id}`, { name: " " })).status).toBe(422)
    expect((await a.request("PATCH", "/api/projects/999", { name: "x" })).status).toBe(404)
  })

  test("handle edit: format is checked, case is folded, a taken handle (any case) is 409", async () => {
    const { a } = await setup()
    const bruno = await join(a, "Bruno")
    expect(await (await bruno.request("PATCH", "/api/me", { handle: " Bru.No " })).json()).toMatchObject({
      handle: "bru.no",
    })
    expect((await bruno.request("PATCH", "/api/me", { handle: "A" })).status).toBe(422)
    expect((await bruno.request("PATCH", "/api/me", { handle: "com espaço" })).status).toBe(422)
    const clash = await bruno.request("PATCH", "/api/me", { handle: "ANA" })
    expect(clash.status).toBe(409)
    expect((await clash.json()).error.message).toMatch(/ana/)
    expect(await (await bruno.request("PATCH", "/api/me", { name: "Bruno C." })).json()).toMatchObject({
      name: "Bruno C.",
      handle: "bru.no",
    })
    expect((await a.request("GET", "/api/users")).status).toBe(200)
  })
})

describe("realtime", () => {
  test("R31 every mutation publishes after commit, with the author's clientId", async () => {
    const { a, project, base } = await setup()
    const seen: unknown[] = []
    const stop = subscribe(project.id, (e) => seen.push(e))
    const headers = { "x-client-id": "tab-a" }
    const call = (method: string, path: string, body?: unknown) =>
      a.request(method, `${base}${path}`, body, headers)
    await call("POST", "/tasks", { title: "Um" })
    await call("POST", "/tasks/1/move", { status: "doing" })
    await call("PATCH", "/tasks/1", { assigneeId: null })
    await call("PATCH", "/tasks/1", { title: "Novo" })
    await call("POST", "/tasks/1/archive")
    await call("POST", "/tasks/1/restore")
    await call("POST", "/tasks/1/archive")
    await call("DELETE", "/tasks/1")
    await a.request("PATCH", `/api/projects/${project.id}`, { name: "X" }, headers)
    await call("POST", "/tasks/99/move", { status: "doing" }) // refused: no event
    stop()
    expect(seen.map((e) => (e as { kind: string }).kind)).toEqual([
      "create",
      "move",
      "assign",
      "edit",
      "archive",
      "restore",
      "archive",
      "delete",
      "project",
    ])
    expect(seen[0]).toEqual({ kind: "create", number: 1, clientId: "tab-a" })
  })

  test("R31 R33 the SSE stream needs a session, skips the caller's own events and cleans up on abort", async () => {
    const { a, project, base } = await setup()
    const url = `/api/projects/${project.id}/events`
    expect((await client().request("GET", url)).status).toBe(401)

    const res = await a.request("GET", `${url}?clientId=tab-a`)
    expect(res.headers.get("content-type")).toMatch(/text\/event-stream/)
    expect(listenerCount(project.id)).toBe(1)
    const reader = (res.body as ReadableStream<Uint8Array>).getReader()
    const decoder = new TextDecoder()
    let text = ""
    const readUntil = async (needle: string) => {
      while (!text.includes(needle)) text += decoder.decode((await reader.read()).value)
    }
    await readUntil("retry:")
    await a.request("POST", `${base}/tasks`, { title: "Meu" }, { "x-client-id": "tab-a" }) // own: filtered
    await a.request("POST", `${base}/tasks`, { title: "Do outro" }, { "x-client-id": "tab-b" })
    await readUntil("event: change")
    expect(text).toContain('data: {"kind":"create","number":2}')
    expect(text).not.toContain('"number":1}')

    await reader.cancel()
    await expect.poll(() => listenerCount(project.id)).toBe(0)
  })
})

test("R47 users list needs a session and exposes only id, name, handle and photo version", async () => {
  expect((await client().request("GET", "/api/users")).status).toBe(401)
  await createUser(db, { ...admin, role: "admin" })
  const { request } = client()
  await request("POST", "/api/session", { email: admin.email, password: admin.password })
  expect(await (await request("GET", "/api/users")).json()).toEqual([
    { id: expect.any(Number), name: "Ana", handle: "ana", avatar: null },
  ])
})
