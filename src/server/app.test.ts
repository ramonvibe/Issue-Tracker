import { describe, expect, test } from "vitest"
import { createApp } from "./app.ts"
import { db } from "./test/db.ts"

const admin = { name: "Ana", email: "ana@example.com", password: "senha-segura-123" }

function client(secureCookies = false) {
  const app = createApp({ db, secureCookies })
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

describe("http", () => {
  test("healthz checks the database and every response carries the CSP", async () => {
    const res = await client().request("GET", "/healthz")
    expect(res.status).toBe(200)
    expect(res.headers.get("content-security-policy")).toContain(
      "frame-ancestors 'self' https://hub.cds.com.br",
    )
  })

  test("setup, me, logout", async () => {
    const { request } = client()
    expect(await (await request("GET", "/api/setup")).json()).toEqual({ needed: true, passwordReset: false })
    expect((await request("POST", "/api/setup", admin)).status).toBe(204)
    expect(await (await request("GET", "/api/me")).json()).toMatchObject({
      email: admin.email,
      role: "admin",
    })
    expect((await request("DELETE", "/api/session")).status).toBe(204)
    const res = await request("GET", "/api/me")
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: { code: "unauthorized", message: expect.any(String) } })
  })

  test("secure mode uses a __Host- cookie with SameSite=None for the iframe", async () => {
    const res = await client(true).request("POST", "/api/setup", admin)
    const cookie = res.headers.get("set-cookie") ?? ""
    expect(cookie).toMatch(/^__Host-hz_session=/)
    expect(cookie).toMatch(/HttpOnly/i)
    expect(cookie).toMatch(/Secure/i)
    expect(cookie).toMatch(/SameSite=None/i)
    expect(cookie).toMatch(/Partitioned/i)
  })

  test("rejects cross-site writes", async () => {
    const { request } = client()
    await request("POST", "/api/setup", admin)
    const attacks: Record<string, string>[] = [
      { "sec-fetch-site": "cross-site" },
      { origin: "https://evil.example" },
    ]
    for (const headers of attacks) {
      const res = await request("POST", "/api/projects", { name: "x" }, headers)
      expect(res.status).toBe(403)
    }
  })

  test("rate limits failed logins per IP", async () => {
    const { request } = client()
    await request("POST", "/api/setup", admin)
    const attempt = () =>
      request("POST", "/api/session", { email: admin.email, password: "senha-errada-123" })
    for (let i = 0; i < 10; i++) expect((await attempt()).status).toBe(401)
    expect((await attempt()).status).toBe(429)
  })

  test("behind a trusted proxy, the login limit is per client (X-Forwarded-For), not per proxy", async () => {
    const app = createApp({ db, secureCookies: false, trustProxy: true })
    const login = (ip: string, password: string) =>
      app.request("/api/session", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": `9.9.9.9, ${ip}` },
        body: JSON.stringify({ email: admin.email, password }),
      })
    await app.request("/api/setup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(admin),
    })
    for (let i = 0; i < 10; i++) expect((await login("10.0.0.1", "senha-errada-123")).status).toBe(401)
    expect((await login("10.0.0.1", admin.password)).status).toBe(429)
    // Another client behind the same proxy, and a spoofed first entry, do not share the lockout.
    expect((await login("10.0.0.2", admin.password)).status).toBe(204)
  })

  test("task routes need a session and unknown ids are 404", async () => {
    const { request } = client()
    expect((await request("GET", "/api/projects")).status).toBe(401)
    await request("POST", "/api/setup", admin)
    expect((await request("GET", "/api/projects/abc/board")).status).toBe(404)
    expect((await request("GET", "/api/projects/999/board")).status).toBe(404)
    const project = await (await request("POST", "/api/projects", { name: "Plataforma" })).json()
    expect((await request("GET", `/api/projects/${project.id}/tasks/9`)).status).toBe(404)
    const bad = await request("POST", `/api/projects/${project.id}/tasks`, { title: "   " })
    expect(bad.status).toBe(422)
  })

  // Signs in, creates a project with `done` finished tasks (each moved to done) and returns helpers.
  async function withProject(done = 0) {
    const c = client()
    await c.request("POST", "/api/setup", admin)
    const project = await (await c.request("POST", "/api/projects", { name: "Plataforma" })).json()
    const base = `/api/projects/${project.id}`
    for (let n = 1; n <= done; n++) {
      await c.request("POST", `${base}/tasks`, { title: `T${n}` })
      await c.request("POST", `${base}/tasks/${n}/move`, { status: "done" })
    }
    return { ...c, base }
  }

  test("R19 R20 R21 version routes need a session; close answers 422 when empty and 409 on a repeated name", async () => {
    const anonymous = client()
    for (const [method, path] of [
      ["GET", "/api/projects/1/versions"],
      ["GET", "/api/projects/1/versions/next-name"],
      ["POST", "/api/projects/1/versions/close"],
      ["PATCH", "/api/projects/1/versions/1"],
      ["GET", "/api/projects/1/metrics"],
    ] as const) {
      expect((await anonymous.request(method, path, method === "GET" ? undefined : {})).status).toBe(401)
    }
    const { request, base } = await withProject()
    const empty = await request("POST", `${base}/versions/close`, {})
    expect(empty.status).toBe(422)
    expect(await empty.json()).toEqual({ error: { code: "version_empty", message: expect.any(String) } })

    await request("POST", `${base}/tasks`, { title: "A" })
    await request("POST", `${base}/tasks/1/move`, { status: "done" })
    expect(await (await request("GET", `${base}/versions/next-name`)).json()).toEqual({ name: "v2" })
    const taken = await request("POST", `${base}/versions/close`, { name: "v1" })
    expect(taken.status).toBe(409)
    expect((await taken.json()).error.code).toBe("version_name_taken")
    expect((await request("POST", `${base}/versions/close`, { name: "  " })).status).toBe(422)

    const closed = await request("POST", `${base}/versions/close`, { name: "v1.1" })
    expect(closed.status).toBe(200)
    expect(await closed.json()).toMatchObject({ closed: { name: "v1" }, opened: { name: "v1.1" } })
    const list = await (await request("GET", `${base}/versions`)).json()
    expect(list.map((v: { name: string }) => v.name)).toEqual(["v1.1", "v1"])
  })

  test("R20a rename answers 409 for a closed version, 404 for an unknown one and 409 for a repeated name", async () => {
    const { request, base } = await withProject(1)
    await request("POST", `${base}/versions/close`, {})
    const [current, closed] = (await (await request("GET", `${base}/versions`)).json()) as { id: number }[]
    const renamed = await request("PATCH", `${base}/versions/${current?.id}`, { name: "Sprint 2" })
    expect(renamed.status).toBe(200)
    expect(await renamed.json()).toEqual({ id: current?.id, name: "Sprint 2" })
    const old = await request("PATCH", `${base}/versions/${closed?.id}`, { name: "x" })
    expect(old.status).toBe(409)
    expect((await old.json()).error.code).toBe("version_closed")
    expect((await request("PATCH", `${base}/versions/${current?.id}`, { name: "v1" })).status).toBe(409)
    expect((await request("PATCH", `${base}/versions/99999`, { name: "x" })).status).toBe(404)
    expect((await request("PATCH", `${base}/versions/abc`, { name: "x" })).status).toBe(404)
  })

  test("R18 the board takes ?v=<id>|all, defaults to the current version and refuses junk", async () => {
    const { request, base } = await withProject(2)
    await request("POST", `${base}/versions/close`, {})
    const [current, closed] = (await (await request("GET", `${base}/versions`)).json()) as { id: number }[]
    const doneOf = async (query: string) =>
      (await (await request("GET", `${base}/board${query}`)).json()).columns.done.length
    expect(await doneOf("")).toBe(0)
    expect(await doneOf(`?v=${current?.id}`)).toBe(0)
    expect(await doneOf(`?v=${closed?.id}`)).toBe(2)
    expect(await doneOf("?v=all")).toBe(2)
    expect((await request("GET", `${base}/board?v=${closed?.id}`).then((r) => r.json())).view).toBe(
      closed?.id,
    )
    expect((await request("GET", `${base}/board?v=abc`)).status).toBe(422)
    expect((await request("GET", `${base}/board?v=9999`)).status).toBe(404)
  })

  test("R29 the metrics route validates its filters", async () => {
    const { request, base } = await withProject(1)
    const ok = await request("GET", `${base}/metrics?v=all&p=none`)
    expect(ok.status).toBe(200)
    expect(await ok.json()).toMatchObject({ filters: { version: "all", person: "none" }, wip: 0 })
    expect((await request("GET", `${base}/metrics?p=zzz`)).status).toBe(422)
    expect((await request("GET", `${base}/metrics?v=9999`)).status).toBe(404)
  })
})
