import { expect, type Page, test } from "@playwright/test"
import { column, signInWithProject } from "./helpers.ts"

const open = async (page: Page, name: string) => {
  const id = await signInWithProject(page, name)
  await page.goto(`/p/${id}`)
  await expect(page.getByLabel("Nova task")).toBeFocused()
  return id
}
const card = (page: Page, n: number) => page.locator(`[data-number="${n}"]`)

test("R1 R2 R4 R11 create, Esc to the card, 3 to Concluído, h back — then reload persists", async ({
  page,
}) => {
  await open(page, "Teclado")

  await page.keyboard.type("Corrigir login")
  await page.keyboard.press("Enter")
  await expect(page.getByLabel("Nova task")).toBeFocused()
  await expect(page.getByLabel("Nova task")).toHaveValue("")
  await page.keyboard.type("Segunda task")
  await page.keyboard.press("Enter")
  // R2: newest on top.
  await expect(column(page, "A fazer").getByRole("link")).toHaveText([
    /#2\s*Segunda task/,
    /#1\s*Corrigir login/,
  ])

  // R4: Esc with an empty input focuses the most recently created card.
  await page.keyboard.press("Escape")
  await expect(card(page, 2)).toBeFocused()

  await page.keyboard.press("3")
  await expect(column(page, "Concluído").getByRole("link")).toHaveText(/#2\s*Segunda task/)
  await expect(card(page, 2)).toBeFocused()
  await page.keyboard.press("h")
  await expect(column(page, "Fazendo").getByRole("link")).toHaveText(/#2/)
  await page.keyboard.press("l")
  await expect(column(page, "Concluído").locator('[data-number="2"]')).toBeFocused()

  // Arrows navigate (skipping the empty column), `c` goes back to the input.
  await page.keyboard.press("ArrowLeft")
  await expect(card(page, 1)).toBeFocused()
  await page.keyboard.press("c")
  await expect(page.getByLabel("Nova task")).toBeFocused()

  await page.reload()
  await expect(column(page, "Concluído").getByRole("link")).toHaveText(/#2\s*Segunda task/)
  await expect(column(page, "A fazer").getByRole("link")).toHaveText(/#1\s*Corrigir login/)
  await expect(column(page, "Concluído")).toContainText("1")
})

test("R4 Esc right after Enter still lands on the new card", async ({ page }) => {
  await open(page, "Rapido")
  await page.keyboard.type("Voa")
  await page.keyboard.press("Enter")
  await page.keyboard.press("Escape")
  await expect(card(page, 1)).toBeFocused()
})

test("R10 R11 drag a card between columns and reorder; reload persists", async ({ page }) => {
  await open(page, "Arrasto")
  for (const title of ["Primeira", "Segunda", "Terceira"]) {
    await page.keyboard.type(title)
    await page.keyboard.press("Enter")
    await expect(card(page, ["Primeira", "Segunda", "Terceira"].indexOf(title) + 1)).toBeVisible()
  }
  const drag = async (from: number, to: string, offsetY = 20) => {
    const source = (await card(page, from).boundingBox())!
    const target = (await column(page, to).boundingBox())!
    await page.mouse.move(source.x + 20, source.y + 20)
    await page.mouse.down()
    await page.mouse.move(source.x + 40, source.y + 40, { steps: 3 })
    await page.mouse.move(target.x + target.width / 2, target.y + offsetY + 40, { steps: 12 })
    await page.mouse.up()
  }
  await drag(1, "Fazendo")
  await expect(column(page, "Fazendo").getByRole("link")).toHaveText(/#1/)
  await drag(1, "Concluído") // Fazendo -> Concluído
  await expect(column(page, "Concluído").getByRole("link")).toHaveText(/#1/)
  await drag(2, "Concluído") // todo -> done directly (R10)
  await expect(column(page, "Concluído").getByRole("link")).toHaveCount(2)
  await expect(column(page, "A fazer").getByRole("link")).toHaveText(/#3/)

  await page.reload()
  await expect(column(page, "Concluído").getByRole("link")).toHaveCount(2)
  await expect(column(page, "A fazer").getByRole("link")).toHaveText(/#3/)
})

test("Enter opens the panel with the transition history and Esc closes it", async ({ page }) => {
  const id = await open(page, "Painel")
  await page.keyboard.type("Revisar texto")
  await page.keyboard.press("Enter")
  await page.keyboard.press("Escape")
  await expect(card(page, 1)).toBeFocused()
  await page.keyboard.press("2")
  await expect(column(page, "Fazendo").locator('[data-number="1"]')).toBeFocused()
  await page.keyboard.press("Enter")

  await expect(page).toHaveURL(new RegExp(`/p/${id}/t/1$`))
  const panel = page.getByRole("dialog", { name: "Task #1" })
  await expect(panel.getByLabel("Título")).toHaveValue("Revisar texto")
  await expect(panel.getByRole("listitem")).toHaveText([/Criada em A fazer/, /A fazer → Fazendo/])

  await page.keyboard.press("Escape")
  await expect(panel).toBeHidden()
  await expect(page).toHaveURL(new RegExp(`/p/${id}$`))
  await expect(card(page, 1)).toBeFocused()
})

test("a server refusal rolls the card back and shows a warning (R32)", async ({ page }) => {
  await open(page, "Rollback")
  await page.keyboard.type("Vai falhar")
  await page.keyboard.press("Enter")
  await page.keyboard.press("Escape")
  await expect(card(page, 1)).toBeFocused()
  await page.route("**/api/projects/*/tasks/1/move", (route) =>
    route.fulfill({
      status: 409,
      json: { error: { code: "version_closed", message: "Recusado pelo servidor" } },
    }),
  )
  await page.keyboard.press("3")
  await expect(page.getByRole("alert")).toHaveText(/Recusado pelo servidor/)
  await expect(column(page, "A fazer").getByRole("link")).toHaveText(/#1/)
  await expect(card(page, 1)).toBeFocused()
})
