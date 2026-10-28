import { expect, type Page, test } from "@playwright/test"
import { column, signInWithProject } from "./helpers.ts"

const card = (page: Page, n: number) => page.locator(`[data-number="${n}"]`)
const ghosts = (page: Page) => page.locator("[data-ghost]")
const selector = (page: Page, name: string) => page.getByRole("button", { name: `Versão exibida: ${name}` })
const done = (page: Page) => column(page, "Concluído")

// Creates tasks #1..#n through the API (todo), then moves the first `finished` of them to done.
async function seed(page: Page, id: number, n: number, finished: number) {
  for (let i = 1; i <= n; i++) {
    await page.request.post(`/api/projects/${id}/tasks`, { data: { title: `Tarefa ${i}` } })
  }
  for (let i = 1; i <= finished; i++) {
    await page.request.post(`/api/projects/${id}/tasks/${i}/move`, { data: { status: "done" } })
  }
}
const versionsOf = async (page: Page, id: number) =>
  (await (await page.request.get(`/api/projects/${id}/versions`)).json()) as {
    id: number
    name: string
    closedAt: string | null
  }[]

async function drag(page: Page, from: number, to: string) {
  const source = (await card(page, from).boundingBox())!
  const target = (await column(page, to).boundingBox())!
  await page.mouse.move(source.x + 20, source.y + 20)
  await page.mouse.down()
  await page.mouse.move(source.x + 40, source.y + 40, { steps: 3 })
  await page.mouse.move(target.x + target.width / 2, target.y + 80, { steps: 12 })
  await page.mouse.up()
}

test("CA2 R19 R20 R18 closing v1 via popover + Enter empties Concluído; v1 and Todas still show the 2 tasks", async ({
  page,
}) => {
  const id = await signInWithProject(page, "CA2")
  await seed(page, id, 3, 2)
  await page.goto(`/p/${id}`)
  await expect(done(page).getByRole("link")).toHaveCount(2)
  await expect(selector(page, "v1")).toBeVisible()

  await page.getByRole("button", { name: "Fechar versão" }).click()
  const name = page.getByLabel("Nome da próxima versão")
  await expect(name).toHaveValue("v2") // R20 suggestion, selected and focused
  await expect(name).toBeFocused()
  await page.keyboard.press("Enter")

  await expect(page.getByText(/v1 fechada · v2 aberta/)).toBeVisible()
  await expect(done(page).getByRole("link")).toHaveCount(0)
  await expect(selector(page, "v2")).toBeVisible()
  await expect(page).not.toHaveURL(/v=/)
  await expect(column(page, "A fazer").getByRole("link")).toHaveCount(1) // todo untouched

  // R18: selector order = current first, then closed ones, then Todas.
  await selector(page, "v2").click()
  await expect(page.getByRole("dialog", { name: "Versão do Concluído" }).getByRole("button")).toHaveText([
    "v2 (atual)",
    "Renomear",
    "v1",
    "Todas",
  ])
  await page.getByRole("button", { name: "v1", exact: true }).click()
  await expect(page).toHaveURL(/v=\d+/)
  await expect(done(page).getByRole("link")).toHaveCount(2)
  await expect(done(page)).toContainText("2 tasks")

  await selector(page, "v1").click()
  await page.getByRole("button", { name: "Todas" }).click()
  await expect(page).toHaveURL(/v=all/)
  await expect(done(page).getByRole("link")).toHaveCount(2)
  await expect(done(page).locator('[data-chip="version"]')).toHaveText(["v1", "v1"])

  await page.reload() // the filter lives in the URL
  await expect(done(page).getByRole("link")).toHaveCount(2)
  expect((await versionsOf(page, id)).map((v) => v.name)).toEqual(["v2", "v1"])
})

test("R19 Esc closes the popover without closing the version", async ({ page }) => {
  const id = await signInWithProject(page, "Esc")
  await seed(page, id, 1, 1)
  await page.goto(`/p/${id}`)
  await page.getByRole("button", { name: "Fechar versão" }).click()
  await expect(page.getByLabel("Nome da próxima versão")).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(page.getByLabel("Nome da próxima versão")).toBeHidden()
  expect(await versionsOf(page, id)).toHaveLength(1)
})

test("CA3 R15 dragging to Concluído stamps the current version, with no dialog", async ({ page }) => {
  const id = await signInWithProject(page, "CA3")
  await seed(page, id, 1, 0)
  await page.goto(`/p/${id}`)
  await expect(card(page, 1)).toBeVisible()
  await drag(page, 1, "Concluído")
  await expect(done(page).getByRole("link")).toHaveText(/#1/)
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(selector(page, "v1")).toBeVisible()
  await expect
    .poll(async () => (await (await page.request.get(`/api/projects/${id}/tasks/1`)).json()).versionName)
    .toBe("v1")
  await card(page, 1).click()
  await expect(page.getByRole("dialog", { name: "Task #1" })).toContainText("Versão v1")
})

test("CA4 R16 a task of the current version leaving Concluído loses it, with no ghost", async ({ page }) => {
  const id = await signInWithProject(page, "CA4a")
  await seed(page, id, 1, 1)
  await page.goto(`/p/${id}`)
  await card(page, 1).focus()
  await page.keyboard.press("2")
  await expect(column(page, "Fazendo").getByRole("link")).toHaveText(/#1/)
  await expect(ghosts(page)).toHaveCount(0)
  // The column shows the optimistic move; the server commit may land a moment later.
  await expect
    .poll(async () => (await page.request.get(`/api/projects/${id}/tasks/1`)).json())
    .toMatchObject({ versionId: null, versionName: null, pastVersions: [] })
})

test("CA4 R17 R17a reopening a task of a closed version leaves a ghost; done again in v2 shows 'já concluída em v1'", async ({
  page,
}) => {
  const id = await signInWithProject(page, "CA4b")
  await seed(page, id, 2, 2)
  await page.request.post(`/api/projects/${id}/versions/close`, { data: {} })
  const [, v1] = await versionsOf(page, id)
  await page.goto(`/p/${id}?v=${v1?.id}`)
  await expect(done(page).getByRole("link")).toHaveCount(2)
  await expect(ghosts(page)).toHaveCount(0)

  // Reopen #2 by keyboard while v1 is on screen: the card leaves and its ghost takes its place.
  await card(page, 2).focus()
  await page.keyboard.press("2")
  await expect(column(page, "Fazendo").getByRole("link")).toHaveText(/#2/)
  await expect(done(page).getByRole("link")).toHaveCount(2) // live #1 + ghost of #2
  await expect(done(page).locator("[data-card]")).toHaveCount(1)
  await expect(ghosts(page)).toHaveCount(1)
  await expect(
    ghosts(page).getByRole("img", { name: "Fantasma: reaberta depois de concluída em v1" }),
  ).toBeVisible()
  await expect(ghosts(page)).toContainText("Tarefa 2")
  await expect(done(page)).toContainText("1 tasks") // the counter counts live cards

  // Ghost is read-only: keyboard navigation skips it, pointer drag does nothing, click opens the real task.
  await expect(ghosts(page).locator("[data-number]")).toHaveCount(0)
  await card(page, 1).focus()
  await page.keyboard.press("j")
  await expect(card(page, 1)).toBeFocused()
  const box = (await ghosts(page).boundingBox())!
  await page.mouse.move(box.x + 30, box.y + 20)
  await page.mouse.down()
  await page.mouse.move(box.x + 60, box.y + 60, { steps: 4 })
  await page.mouse.move(box.x + 200, (await column(page, "A fazer").boundingBox())!.y + 100, { steps: 8 })
  await page.mouse.up()
  await expect(ghosts(page)).toHaveCount(1)
  await expect(column(page, "A fazer").getByRole("link")).toHaveCount(0)

  await ghosts(page).getByRole("link").click()
  await expect(page).toHaveURL(new RegExp(`/p/${id}/t/2\\?v=${v1?.id}$|/p/${id}/t/2$`))
  const panel = page.getByRole("dialog", { name: "Task #2" })
  await expect(panel).toContainText("já concluída em v1")
  await panel.getByRole("button", { name: "Concluído" }).click()
  await expect(panel).toContainText("Versão v2")
  await page.keyboard.press("Escape")

  await page.goto(`/p/${id}`) // current version (v2)
  await expect(card(page, 2)).toContainText("já concluída em v1")
  await expect(done(page).getByRole("link")).toHaveCount(1)
  await expect(selector(page, "v2")).toBeVisible()
  await selector(page, "v2").click()
  await page.getByRole("button", { name: "v1", exact: true }).click()
  await expect(done(page).getByRole("link")).toHaveCount(2) // live #1 + ghost of #2
  await expect(ghosts(page)).toHaveCount(1)
})

test("R21 closing is disabled until a task is done", async ({ page }) => {
  const id = await signInWithProject(page, "R21")
  await seed(page, id, 1, 0)
  await page.goto(`/p/${id}`)
  const close = page.getByRole("button", { name: "Fechar versão" })
  await expect(close).toBeDisabled()
  await expect(page.getByTitle("Conclua ao menos uma task")).toBeVisible()
  await card(page, 1).focus()
  await page.keyboard.press("3")
  await expect(done(page).getByRole("link")).toHaveCount(1)
  await expect(close).toBeEnabled()
})

test("R20a R20 rename the current version; closed ones offer no rename; a repeated name is refused", async ({
  page,
}) => {
  const id = await signInWithProject(page, "Renomear")
  await seed(page, id, 1, 1)
  await page.goto(`/p/${id}`)
  await selector(page, "v1").click()
  await page.getByRole("button", { name: "Renomear v1" }).click()
  const input = page.getByLabel("Novo nome da versão")
  await input.fill("Beta")
  await page.keyboard.press("Enter")
  await expect(selector(page, "Beta")).toBeVisible()
  expect((await versionsOf(page, id)).map((v) => v.name)).toEqual(["Beta"])

  await page.getByRole("button", { name: "Fechar versão" }).click()
  await page.getByLabel("Nome da próxima versão").fill("Beta")
  await page.keyboard.press("Enter")
  await expect(page.getByRole("alert")).toHaveText(/Já existe uma versão Beta/)
  await page.getByLabel("Nome da próxima versão").fill("Beta 2")
  await page.keyboard.press("Enter")
  await expect(selector(page, "Beta 2")).toBeVisible()

  await selector(page, "Beta 2").click()
  await expect(page.getByRole("button", { name: /^Renomear/ })).toHaveCount(1)
  await expect(page.getByRole("button", { name: "Renomear Beta 2" })).toBeVisible()
})
