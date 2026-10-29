import { createHash, randomBytes } from "node:crypto"
import { expect, test } from "@playwright/test"
import postgres from "postgres"
import { registerMember, signInWithProject } from "./helpers.ts"

test("R48 'Esqueci minha senha' responde igual para qualquer email", async ({ browser }) => {
  const page = await (await browser.newContext()).newPage()
  await page.goto("/login")
  await page.getByRole("link", { name: "Esqueci minha senha" }).click()
  await page.getByLabel("Email").fill("ninguem@example.com")
  await page.getByRole("button", { name: "Enviar link" }).click()
  await expect(page.getByRole("status")).toContainText("Se houver uma conta com esse email")
})

test("R48 o link do email define a nova senha e já entra; depois não vale mais", async ({
  page,
  browser,
}) => {
  await signInWithProject(page, "Senha")
  const hugo = await registerMember(page, "Hugo")
  // The email itself is not reachable from the browser: seed a link the way requestReset stores it.
  const token = randomBytes(32).toString("base64url")
  const sql = postgres(
    process.env.E2E_DATABASE_URL ?? "postgres://horizonte:horizonte@127.0.0.1:5434/horizonte_e2e",
  )
  await sql`insert into password_resets (token_hash, user_id, expires_at)
    select ${createHash("sha256").update(token).digest("hex")}, id, now() + interval '1 hour'
    from users where email = ${hugo.email}`
  await sql.end()

  const guest = await (await browser.newContext()).newPage()
  await guest.goto(`/redefinir/${token}`)
  await guest.getByLabel("Nova senha").fill("nova-senha-do-hugo-789")
  await guest.getByRole("button", { name: "Salvar e entrar" }).click()
  await expect(guest.getByRole("heading", { name: "Projetos" })).toBeVisible()

  await guest.goto(`/redefinir/${token}`)
  await expect(guest.getByRole("alert")).toContainText("expirou ou já foi usado")
  const login = await guest.request.post("/api/session", {
    data: { email: hugo.email, password: "nova-senha-do-hugo-789" },
  })
  expect(login.ok()).toBe(true)
})
