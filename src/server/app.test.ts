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
    expect(await (await request("GET", "/api/setup")).json()).toEqual({ needed: true })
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
})
