import { eq } from "drizzle-orm"
import { describe, expect, test } from "vitest"
import { createApp } from "./app.ts"
import type { Mail } from "./password-reset.ts"
import { passwordResets } from "./schema.ts"
import { db } from "./test/db.ts"

const admin = { name: "Ana", email: "ana@example.com", password: "senha-segura-123" }
const NEW_PASSWORD = "outra-senha-longa-456"

function server(withMail = true) {
  const sent: Mail[] = []
  const app = createApp({
    db,
    secureCookies: false,
    baseUrl: "https://motion.example.com/",
    mailer: withMail
      ? async (mail) => {
          sent.push(mail)
        }
      : undefined,
  })
  const client = () => {
    let cookie = ""
    return async (method: string, path: string, body?: unknown) => {
      const res = await app.request(path, {
        method,
        headers: { "content-type": "application/json", cookie },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      const setCookie = res.headers.get("set-cookie")
      if (setCookie) cookie = setCookie.split(";")[0] ?? ""
      return res
    }
  }
  const linkIn = (mail: Mail | undefined) =>
    mail?.text.match(/https:\/\/motion\.example\.com\/redefinir\/([\w-]+)/)?.[1]
  return { sent, client, linkIn }
}

async function withAdmin(withMail = true) {
  const s = server(withMail)
  const ana = s.client()
  await ana("POST", "/api/setup", admin)
  return { ...s, ana }
}

describe("redefinir senha", () => {
  test("R48 email existente recebe o link; desconhecido recebe a mesma resposta e nenhum email", async () => {
    const { sent, client, linkIn } = await withAdmin()
    const guest = client()
    expect((await guest("POST", "/api/password-resets", { email: "ninguem@example.com" })).status).toBe(204)
    expect(sent).toHaveLength(0)
    expect((await guest("POST", "/api/password-resets", { email: "  ANA@example.com " })).status).toBe(204)
    expect(sent).toHaveLength(1)
    expect(sent[0]?.to).toBe("ana@example.com")
    expect(linkIn(sent[0])).toMatch(/^[\w-]{43}$/)
  })

  test("R48 o link troca a senha, já entra, derruba as outras sessões e vale uma vez", async () => {
    const { sent, client, linkIn, ana } = await withAdmin()
    const guest = client()
    await guest("POST", "/api/password-resets", { email: admin.email })
    const token = linkIn(sent[0])

    expect((await guest("GET", `/api/password-resets/${token}`)).status).toBe(200)
    expect((await guest("POST", `/api/password-resets/${token}`, { password: "curta" })).status).toBe(422)
    expect((await guest("POST", `/api/password-resets/${token}`, { password: NEW_PASSWORD })).status).toBe(
      204,
    )
    expect((await guest("GET", "/api/me")).status).toBe(200)
    expect((await ana("GET", "/api/me")).status).toBe(401)

    const login = client()
    expect((await login("POST", "/api/session", admin)).status).toBe(401)
    expect((await login("POST", "/api/session", { ...admin, password: NEW_PASSWORD })).status).toBe(204)

    expect((await guest("GET", `/api/password-resets/${token}`)).status).toBe(410)
    expect((await guest("POST", `/api/password-resets/${token}`, { password: NEW_PASSWORD })).status).toBe(
      410,
    )
  })

  test("R48 usar um link invalida os outros pendentes; link vencido responde 410", async () => {
    const { sent, client, linkIn } = await withAdmin()
    const guest = client()
    await guest("POST", "/api/password-resets", { email: admin.email })
    await guest("POST", "/api/password-resets", { email: admin.email })
    const [first, second] = [linkIn(sent[0]), linkIn(sent[1])]
    await guest("POST", `/api/password-resets/${second}`, { password: NEW_PASSWORD })
    expect((await guest("GET", `/api/password-resets/${first}`)).status).toBe(410)

    await guest("POST", "/api/password-resets", { email: admin.email })
    await db
      .update(passwordResets)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(passwordResets.userId, 1))
    expect((await guest("GET", `/api/password-resets/${linkIn(sent[2])}`)).status).toBe(410)
  })

  test("R48 no máximo 3 emails por hora para a mesma conta", async () => {
    const { sent, client } = await withAdmin()
    const guest = client()
    for (let i = 0; i < 5; i++) {
      expect((await guest("POST", "/api/password-resets", { email: admin.email })).status).toBe(204)
    }
    expect(sent).toHaveLength(3)
  })

  test("R48 sem SMTP configurado o recurso fica desligado", async () => {
    const { client } = await withAdmin(false)
    const guest = client()
    expect(await (await guest("GET", "/api/setup")).json()).toEqual({ needed: false, passwordReset: false })
    expect((await guest("POST", "/api/password-resets", { email: admin.email })).status).toBe(404)
  })
})

describe("changing passwords while signed in", () => {
  test("anyone changes their own with the current one; other sessions end, this one stays", async () => {
    const { client } = server(false)
    const a = client()
    await a("POST", "/api/setup", admin)
    const other = client()
    await other("POST", "/api/session", { email: admin.email, password: admin.password })

    expect(
      (await a("PUT", "/api/me/password", { current: "errada-errada-1", password: NEW_PASSWORD })).status,
    ).toBe(422)
    expect((await a("PUT", "/api/me/password", { current: admin.password, password: "curta" })).status).toBe(
      422,
    )
    expect(
      (await a("PUT", "/api/me/password", { current: admin.password, password: NEW_PASSWORD })).status,
    ).toBe(204)

    expect((await a("GET", "/api/me")).status).toBe(200)
    expect((await other("GET", "/api/me")).status).toBe(401)
    expect(
      (await client()("POST", "/api/session", { email: admin.email, password: NEW_PASSWORD })).status,
    ).toBe(204)
  })

  test("an admin sets someone's password; a member cannot", async () => {
    const { client } = server(false)
    const a = client()
    await a("POST", "/api/setup", admin)
    const { token } = await (await a("POST", "/api/invites")).json()
    const bia = client()
    const bruno = { name: "Bia", email: "bia@example.com", password: "senha-da-bia-123" }
    expect((await bia("POST", `/api/invites/${token}`, bruno)).ok).toBe(true)
    const { id } = await (await bia("GET", "/api/me")).json()
    const { id: adminId } = await (await a("GET", "/api/me")).json()

    expect((await bia("PUT", `/api/users/${adminId}/password`, { password: NEW_PASSWORD })).status).toBe(403)
    expect((await a("PUT", "/api/users/999/password", { password: NEW_PASSWORD })).status).toBe(404)
    expect((await a("PUT", `/api/users/${id}/password`, { password: NEW_PASSWORD })).status).toBe(204)

    expect((await bia("GET", "/api/me")).status).toBe(401)
    expect(
      (await client()("POST", "/api/session", { email: bruno.email, password: NEW_PASSWORD })).status,
    ).toBe(204)
  })
})
