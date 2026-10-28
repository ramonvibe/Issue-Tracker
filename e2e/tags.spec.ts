import { expect, type Page, test } from "@playwright/test"
import { column, signInWithProject } from "./helpers.ts"

const open = async (page: Page, name: string, query = "") => {
  const id = await signInWithProject(page, name)
  await page.goto(`/p/${id}${query}`)
  await expect(page.getByLabel("Nova task")).toBeFocused()
  return id
}
const create = async (page: Page, title: string) => {
  const input = page.getByLabel("Nova task")
  await input.fill(title)
  await input.press("Enter")
  await expect(input).toHaveValue("")
}
const card = (page: Page, n: number) => page.locator(`[data-number="${n}"]`)
const chip = (page: Page, tag: string) => page.getByRole("button", { name: `Filtrar por #${tag}` })

test("R40 '#' autocompletes the project's tags and the card shows the tags as chips", async ({ page }) => {
  await open(page, "Tags")
  await create(page, "Primeira #bug #backend")
  await create(page, "Segunda #bug")
  // The tags leave the title and show up as chips; "#bug" is the most used, so it comes first.
  await expect(card(page, 1)).toContainText("Primeira")
  await expect(card(page, 1)).not.toContainText("#bug #backend Primeira")
  await expect(page.locator('[data-card="1"]').getByRole("button", { name: /^Filtrar por/ })).toHaveText([
    "#bug",
    "#backend",
  ])

  const input = page.getByLabel("Nova task")
  await input.fill("Terceira #b")
  const list = page.getByRole("listbox", { name: "Tags" })
  await expect(list.getByRole("option")).toHaveText(["#bug", "#backend"])
  await page.keyboard.press("Tab")
  await expect(input).toHaveValue("Terceira #bug ")
  await expect(list).toBeHidden()

  // Enter on a partial tag completes it; on the whole tag it creates, like the @mention (R7).
  await input.fill("Quarta #back")
  await page.keyboard.press("Enter")
  await expect(input).toHaveValue("Quarta #backend ")
  await input.fill("Quinta #bug")
  await expect(list).toBeVisible()
  await page.keyboard.press("Enter")
  await expect(input).toHaveValue("")
  await expect(column(page, "A fazer").getByRole("link").first()).toContainText("Quinta")
  await expect(
    page.locator('[data-card="3"]').getByRole("button", { name: "Filtrar por #bug" }),
  ).toBeVisible()

  // A tag that does not exist yet opens no list, and Enter creates it.
  await input.fill("Sexta #novo")
  await expect(list).toBeHidden()
  await page.keyboard.press("Enter")
  await expect(
    page.locator('[data-card="4"]').getByRole("button", { name: "Filtrar por #novo" }),
  ).toBeVisible()
})

test("R41 clicking a chip filters the whole board by that tag; the pill clears it", async ({ page }) => {
  const id = await open(page, "Filtro", "?v=all")
  await create(page, "Alfa #bug")
  await create(page, "Beta #ui")
  await create(page, "Gama #bug #ui")
  await create(page, "Delta")
  await card(page, 1).focus()
  await page.keyboard.press("2")
  await expect(column(page, "Fazendo").locator('[data-number="1"]')).toBeVisible()
  await card(page, 3).focus()
  await page.keyboard.press("3")
  await expect(column(page, "Concluído").locator('[data-number="3"]')).toBeVisible()

  // Click: filters all three columns, keeps ?v, does not open the panel (and a click is not a drag).
  await chip(page, "bug").first().click()
  await expect(page).toHaveURL(new RegExp(`/p/${id}\\?(v=all&tag=bug|tag=bug&v=all)$`))
  await expect(column(page, "A fazer").getByRole("link")).toHaveCount(0)
  await expect(column(page, "Fazendo").getByRole("link")).toHaveCount(1)
  await expect(column(page, "Concluído").getByRole("link")).toHaveCount(1)
  await expect(column(page, "Fazendo")).toContainText("Alfa")
  await expect(column(page, "Concluído")).toContainText("Gama")
  await expect(page.getByText("Beta")).toBeHidden()
  await expect(page.getByText("Delta")).toBeHidden()
  await expect(column(page, "Fazendo")).toContainText("1")
  await expect(page.getByRole("dialog")).toHaveCount(0)

  // Keyboard: Enter on a chip switches the filter (one tag at a time).
  await chip(page, "ui").focus()
  await page.keyboard.press("Enter")
  await expect(page).toHaveURL(/tag=ui/)
  await expect(page).not.toHaveURL(/tag=bug/)
  await expect(column(page, "A fazer").getByRole("link")).toHaveCount(1)
  await expect(column(page, "A fazer")).toContainText("Beta")

  // Reload keeps the filter (it lives in the URL); the pill clears it and the version filter stays.
  await page.reload()
  await expect(page.getByRole("button", { name: "Limpar filtro #ui" })).toBeVisible()
  await expect(column(page, "A fazer").getByRole("link")).toHaveCount(1)
  await page.getByRole("button", { name: "Limpar filtro #ui" }).click()
  await expect(page).toHaveURL(new RegExp(`/p/${id}\\?v=all$`))
  await expect(page.getByRole("button", { name: /^Limpar filtro/ })).toHaveCount(0)
  await expect(column(page, "A fazer").getByRole("link")).toHaveCount(2)
})

test("R42 the panel adds tags (autocomplete, Enter) and removes them with ×", async ({ page }) => {
  const id = await open(page, "Painel")
  await create(page, "Com tag #existente")
  await create(page, "Sem tag")
  await page.goto(`/p/${id}/t/2`)
  const panel = page.getByRole("dialog", { name: "Task #2" })
  // R9 spirit: no tags, no row — only the "+ Tag" button.
  await expect(panel.getByLabel("Adicionar tag")).toHaveCount(0)
  await panel.getByRole("button", { name: "+ Tag" }).click()
  const input = panel.getByLabel("Adicionar tag")
  await expect(input).toBeFocused()
  await input.fill("exi")
  await expect(panel.getByRole("option")).toHaveText(["#existente"])
  await page.keyboard.press("Tab")
  await expect(input).toHaveValue("existente")
  await page.keyboard.press("Enter")
  await expect(panel.locator("[data-tag]")).toHaveText(["#existente×"])
  await input.fill("#Nova-Tag")
  await page.keyboard.press("Enter")
  await expect(panel.locator("[data-tag]")).toHaveText(["#existente×", "#nova-tag×"])
  await input.fill("1invalida")
  await page.keyboard.press("Enter")
  await expect(panel.getByRole("alert")).toContainText("Tag inválida")

  await page.reload()
  await expect(page.getByRole("dialog", { name: "Task #2" }).locator("[data-tag]")).toHaveText([
    "#existente×",
    "#nova-tag×",
  ])
  await page.getByRole("button", { name: "Remover #existente" }).click()
  await expect(page.getByRole("dialog").locator("[data-tag]")).toHaveText(["#nova-tag×"])
  await page.getByRole("button", { name: "Remover #nova-tag" }).click()
  await expect(page.getByRole("dialog").locator("[data-tag]")).toHaveCount(0)
  await page.keyboard.press("Escape")
  // The card chips follow, and the tag nobody uses is gone from the autocomplete.
  await expect(page.locator('[data-card="2"]').getByRole("button", { name: /^Filtrar por/ })).toHaveCount(0)
  await page.getByLabel("Nova task").fill("x #n")
  await expect(page.getByRole("listbox", { name: "Tags" })).toHaveCount(0)
  await page.getByLabel("Nova task").fill("x #e")
  await expect(page.getByRole("listbox", { name: "Tags" }).getByRole("option")).toHaveText(["#existente"])
})
