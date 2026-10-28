import { describe, expect, test } from "vitest"
import { createApp } from "./app.ts"
import { db } from "./test/db.ts"

const admin = { name: "Ana", email: "ana@example.com", password: "senha-segura-123" }

async function setup() {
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
  await request("POST", "/api/setup", admin)
  const project = await (await request("POST", "/api/projects", { name: "Plataforma" })).json()
  return { request, base: `/api/projects/${project.id}` }
}

describe("tags", () => {
  test("R40 R6 R1 '#tags' and '@mention' leave the title; tags are lowercase and deduped", async () => {
    const { request, base } = await setup()
    const res = await request("POST", `${base}/tasks`, { title: "Corrigir login #bug @ana #Auth #BUG" })
    expect(res.status).toBe(201)
    expect(await res.json()).toMatchObject({ title: "Corrigir login", tags: ["bug", "auth"] })
    const board = await (await request("GET", `${base}/board`)).json()
    expect(board.columns.todo[0]).toMatchObject({ title: "Corrigir login", tags: ["bug", "auth"] })
    expect(board.columns.todo[0].assigneeId).not.toBeNull()
    // "#12" is a task reference, not a tag.
    const ref = await (await request("POST", `${base}/tasks`, { title: "Ver #12" })).json()
    expect(ref).toMatchObject({ title: "Ver #12", tags: [] })
  })

  test("R40 R1 a title made only of tags is refused with 422 and nothing is created", async () => {
    const { request, base } = await setup()
    expect((await request("POST", `${base}/tasks`, { title: "#bug #auth" })).status).toBe(422)
    expect((await request("POST", `${base}/tasks`, { title: "@ana #bug" })).status).toBe(422)
    expect((await (await request("GET", `${base}/board`)).json()).columns.todo).toEqual([])
    expect((await (await request("POST", `${base}/tasks`, { title: "ok" })).json()).number).toBe(1)
  })

  test("R42 PATCH tags lowercases, dedupes, replaces and validates the format", async () => {
    const { request, base } = await setup()
    await request("POST", `${base}/tasks`, { title: "Task #bug" })
    const patch = (tags: unknown) => request("PATCH", `${base}/tasks/1`, { tags })
    expect(await (await patch(["Front", "front", "api_v2", "a-b"])).json()).toMatchObject({
      tags: ["front", "api_v2", "a-b"],
    })
    expect((await (await request("GET", `${base}/board`)).json()).columns.todo[0].tags).toEqual([
      "front",
      "api_v2",
      "a-b",
    ])
    expect(await (await patch([])).json()).toMatchObject({ tags: [] })
    for (const bad of [["1abc"], ["com espaço"], ["-x"], ["x".repeat(31)], [""], "bug", [3]]) {
      expect((await patch(bad)).status, JSON.stringify(bad)).toBe(422)
    }
    expect((await patch(["x".repeat(30)])).status).toBe(200)
  })

  test("R40 GET /tags lists tags by usage, then alphabetically, and ignores archived tasks", async () => {
    const { request, base } = await setup()
    for (const title of ["a #zeta #bug", "b #bug", "c #bug #alfa", "d #zeta", "e #morta"]) {
      await request("POST", `${base}/tasks`, { title })
    }
    expect(await (await request("GET", `${base}/tags`)).json()).toEqual(["bug", "zeta", "alfa", "morta"])
    await request("POST", `${base}/tasks/5/archive`)
    expect(await (await request("GET", `${base}/tags`)).json()).toEqual(["bug", "zeta", "alfa"])
    await request("POST", `${base}/tasks/3/archive`)
    expect(await (await request("GET", `${base}/tags`)).json()).toEqual(["bug", "zeta"])
    expect((await request("GET", "/api/projects/9999/tags")).status).toBe(404)
  })

  test("R40 task detail and graveyard carry tags", async () => {
    const { request, base } = await setup()
    await request("POST", `${base}/tasks`, { title: "x #bug" })
    expect(await (await request("GET", `${base}/tasks/1`)).json()).toMatchObject({ tags: ["bug"] })
    await request("POST", `${base}/tasks/1/archive`)
    expect(await (await request("GET", `${base}/graveyard`)).json()).toMatchObject([{ tags: ["bug"] }])
  })
})
