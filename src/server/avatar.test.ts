import { describe, expect, test } from "vitest"
import { createApp } from "./app.ts"
import { db } from "./test/db.ts"
import { avatarType } from "./users.ts"

const admin = { name: "Ana", email: "ana@example.com", password: "senha-segura-123" }
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
const GIF = new Uint8Array([...new TextEncoder().encode("GIF89a"), 1, 2, 3])

function client() {
  const app = createApp({ db, secureCookies: false })
  let cookie = ""
  const request = async (method: string, path: string, body?: unknown, raw?: Uint8Array<ArrayBuffer>) => {
    const res = await app.request(path, {
      method,
      headers: { "content-type": raw ? "application/octet-stream" : "application/json", cookie },
      body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
    })
    const setCookie = res.headers.get("set-cookie")
    if (setCookie) cookie = setCookie.split(";")[0] ?? ""
    return res
  }
  return { request }
}

async function signedIn() {
  const a = client()
  await a.request("POST", "/api/setup", admin)
  const me = (await (await a.request("GET", "/api/me")).json()) as { id: number; avatar: number | null }
  return { a, me }
}

describe("foto de perfil", () => {
  test("R47 o tipo vem dos bytes: PNG, JPEG, GIF e WebP passam; SVG e texto não", () => {
    expect(avatarType(PNG)).toBe("image/png")
    expect(avatarType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg")
    expect(avatarType(GIF)).toBe("image/gif")
    expect(avatarType(new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 "))).toBe("image/webp")
    expect(avatarType(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull()
    expect(avatarType(new TextEncoder().encode("RIFF\0\0\0\0WAVE"))).toBeNull()
  })

  test("R47 enviar, servir com o tipo certo, aparecer na lista de pessoas e remover", async () => {
    const { a, me } = await signedIn()
    expect(me.avatar).toBeNull()

    const put = await a.request("PUT", "/api/me/avatar", undefined, GIF)
    expect(put.status).toBe(200)
    const v1 = ((await put.json()) as { avatar: number }).avatar
    expect(v1).toBeGreaterThan(0)

    const img = await a.request("GET", `/api/users/${me.id}/avatar?v=${v1}`)
    expect(img.status).toBe(200)
    expect(img.headers.get("content-type")).toBe("image/gif")
    expect(img.headers.get("cache-control")).toContain("immutable")
    expect(img.headers.get("x-content-type-options")).toBe("nosniff")
    expect(new Uint8Array(await img.arrayBuffer())).toEqual(GIF)

    // A new photo gets a new version, so cached copies of the old URL never show up again.
    const v2 = (
      (await (await a.request("PUT", "/api/me/avatar", undefined, PNG)).json()) as { avatar: number }
    ).avatar
    expect(v2).toBeGreaterThan(v1)
    const people = (await (await a.request("GET", "/api/users")).json()) as {
      id: number
      avatar: number | null
    }[]
    expect(people.find((u) => u.id === me.id)?.avatar).toBe(v2)

    const removed = await a.request("DELETE", "/api/me/avatar")
    expect(((await removed.json()) as { avatar: number | null }).avatar).toBeNull()
    expect((await a.request("GET", `/api/users/${me.id}/avatar`)).status).toBe(404)
  })

  test("R47 SVG responde 422, acima de 5 MB responde 413, sem sessão responde 401", async () => {
    const { a, me } = await signedIn()
    const svg = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    )
    expect((await a.request("PUT", "/api/me/avatar", undefined, svg)).status).toBe(422)
    const big = new Uint8Array(5 * 1024 * 1024 + 1)
    big.set(PNG)
    expect((await a.request("PUT", "/api/me/avatar", undefined, big)).status).toBe(413)
    expect(
      ((await (await a.request("GET", "/api/me")).json()) as { avatar: number | null }).avatar,
    ).toBeNull()

    const anonymous = client()
    expect((await anonymous.request("GET", `/api/users/${me.id}/avatar`)).status).toBe(401)
    expect((await anonymous.request("PUT", "/api/me/avatar", undefined, PNG)).status).toBe(401)
  })
})
