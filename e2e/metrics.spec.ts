import { expect, type Page, test } from "@playwright/test"
import { registerMember, signInWithProject } from "./helpers.ts"

const tile = (page: Page, name: string) =>
  page.locator("section", { has: page.getByRole("heading", { name }) })
const value = (page: Page, name: string) => tile(page, name).locator("p").first()
const perVersion = async (page: Page) => {
  const figure = page.getByRole("figure").filter({ hasText: "Concluídas por versão" })
  await expect(figure.locator("tbody tr").first()).toBeAttached()
  // The table sits in a closed <details>: read the DOM text instead of the rendered text.
  return figure
    .locator("tbody tr")
    .evaluateAll((trs) =>
      trs.map((tr) => [...(tr as HTMLTableRowElement).cells].map((c) => c.textContent).join(" ")),
    )
}
const row = (cells: string[]) => cells.map((c) => c.replace(/\s+/g, " ").trim())

test("m toggles between Board and Métricas and the tabs reflect the current page", async ({ page }) => {
  const id = await signInWithProject(page, "Abas")
  await page.goto(`/p/${id}`)
  const nav = page.getByRole("navigation", { name: "Seções do projeto" })
  await expect(nav.getByRole("link", { name: "Board" })).toHaveAttribute("aria-current", "page")
  await expect(nav.getByRole("link", { name: "Métricas" })).not.toHaveAttribute("aria-current", "page")
  await page.getByRole("heading", { level: 1 }).click() // the quick-create field owns the keys until focus leaves it
  await page.keyboard.press("m")
  await expect(page).toHaveURL(new RegExp(`/p/${id}/metricas$`))
  await expect(nav.getByRole("link", { name: "Métricas" })).toHaveAttribute("aria-current", "page")
  await expect(nav.getByRole("link", { name: "Board" })).not.toHaveAttribute("aria-current", "page")
  await page.keyboard.press("m")
  await expect(page).toHaveURL(new RegExp(`/p/${id}$`))
  await expect(page.getByLabel("Nova task")).toBeVisible()
  // Typing an "m" in the quick-create field must not navigate.
  await page.getByLabel("Nova task").fill("m")
  await page.getByLabel("Nova task").press("m")
  await expect(page).toHaveURL(new RegExp(`/p/${id}$`))
  await nav.getByRole("link", { name: "Métricas" }).click()
  await expect(page).toHaveURL(new RegExp(`/p/${id}/metricas$`))
})

test("CA8 R27 R28 R29 R30 R17b dashboard over a known history, per person, realtime ghosts flag", async ({
  page,
}) => {
  const id = await signInWithProject(page, "CA8")
  const bob = await registerMember(page, "Bob")
  await page.request.post("/api/session", { data: { email: bob.email, password: bob.password } }) // learn Bob's id
  const users = (await (await page.request.get("/api/users")).json()) as { id: number; name: string }[]
  await page.request.post("/api/session", {
    data: { email: "ana@example.com", password: "senha-segura-123" },
  })
  const [ana, bobId] = [users.find((u) => u.name === "Ana")?.id, users.find((u) => u.name === "Bob")?.id]
  const base = `/api/projects/${id}`
  const post = (path: string, data: object) => page.request.post(`${base}${path}`, { data })
  const move = (n: number, status: string) => post(`/tasks/${n}/move`, { status })

  // #1 ana, #2 bob, #3 ana, #4 ana (doing), #5 nobody (doing).
  for (const title of ["Um", "Dois", "Três", "Quatro", "Cinco"]) await post("/tasks", { title })
  for (const [n, assigneeId] of [
    [1, ana],
    [2, bobId],
    [3, ana],
    [4, ana],
  ] as const) {
    await page.request.patch(`${base}/tasks/${n}`, { data: { assigneeId } })
  }
  await move(1, "doing")
  await move(1, "done")
  await move(2, "done")
  await move(3, "doing")
  await move(3, "done")
  await move(4, "doing")
  await move(5, "doing")
  await post("/versions/close", {}) // v1 closed: #1, #2, #3
  await move(3, "doing") // ghost of #3 in v1
  await move(3, "done") // done again, now in v2

  await page.goto(`/p/${id}/metricas`)
  await expect(page.getByLabel("Versão")).toHaveValue(/\d+/)
  await expect(page.getByLabel("Versão").locator("option:checked")).toHaveText("v2 (atual)")
  // WIP (R27): #4 and #5, whatever the version.
  await expect(value(page, "WIP atual")).toHaveText("2")
  // Default version filter = current: only #3 finished in v2 (R29).
  await expect(tile(page, "Lead time")).toContainText("1 task")
  expect(row(await perVersion(page))).toEqual(["v1 3", "v2 1"]) // R28 + R17b: #1, #2 and the ghost of #3

  await page.getByLabel("Versão").selectOption("all")
  await expect(page).toHaveURL(/v=all/)
  await expect(tile(page, "Lead time")).toContainText("4 tasks")

  await page.getByLabel("Pessoa").selectOption({ label: "Ana" })
  await expect(page).toHaveURL(/p=\d+/)
  await expect(value(page, "WIP atual")).toHaveText("1") // only #4
  await expect(tile(page, "Lead time")).toContainText("3 tasks") // #1, ghost of #3, #3
  expect(row(await perVersion(page))).toEqual(["v1 2", "v2 1"])

  await page.getByLabel("Pessoa").selectOption({ label: "Bob" })
  await expect(value(page, "WIP atual")).toHaveText("0")
  expect(row(await perVersion(page))).toEqual(["v1 1", "v2 0"])

  // R30: nobody-owned tasks never finished, so there is no lead time: "—", never 0.
  await page.getByLabel("Pessoa").selectOption("none")
  await expect(value(page, "WIP atual")).toHaveText("1") // #5
  await expect(value(page, "Lead time")).toHaveText("—")
  await expect(value(page, "Cycle time")).toHaveText("—")

  // R17b in realtime: another client removes the ghosts from the metrics; this page follows without reload.
  await page.getByLabel("Pessoa").selectOption("all")
  expect(row(await perVersion(page))).toEqual(["v1 3", "v2 1"])
  await page.request.patch(base, { data: { ghostsInMetrics: false } })
  await expect(tile(page, "Lead time")).toContainText("3 tasks")
  await expect.poll(async () => row(await perVersion(page))).toEqual(["v1 2", "v2 1"])
  await expect(page.getByText("Fantasmas fora das métricas")).toBeVisible()

  // The Board tab is one click away and keeps working.
  await page.goto(
    `/p/${id}/metricas?v=${(await (await page.request.get(`${base}/versions`)).json())[1].id}&p=${ana}`,
  )
  await expect(page.getByLabel("Versão").locator("option:checked")).toHaveText("v1")
  await expect(page.getByLabel("Pessoa").locator("option:checked")).toHaveText("Ana")
})

test("R30 a project with no history shows '—' for lead and cycle time and the loader leaves", async ({
  page,
}) => {
  const id = await signInWithProject(page, "Vazio")
  await page.goto(`/p/${id}/metricas`)
  await expect(value(page, "Lead time")).toHaveText("—")
  await expect(value(page, "Cycle time")).toHaveText("—")
  await expect(value(page, "WIP atual")).toHaveText("0")
  await expect(page.locator(".bh-loader")).toHaveCount(0)
})
