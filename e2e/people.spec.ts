import { expect, type Page, test } from "@playwright/test"
import { admin, column, password, registerMember, signInWithProject } from "./helpers.ts"

const open = async (page: Page, name: string) => {
  const id = await signInWithProject(page, name)
  await page.goto(`/p/${id}`)
  await expect(page.getByLabel("Nova task")).toBeFocused()
  return id
}
const card = (page: Page, n: number) => page.locator(`[data-number="${n}"]`)
const quick = (page: Page, text: string) =>
  page
    .getByLabel("Nova task")
    .fill(text)
    .then(() => page.keyboard.press("Enter"))

test("CA1 R6 from the open board: type a mention + Enter, Esc, 3 — 3 interactions, Concluído, assigned to Ana", async ({
  page,
}) => {
  await signInWithProject(page, "CA1")
  const bia = await registerMember(page, "Bia")
  // Work as Bia, so that "@ana" is another person and not "me".
  await page.request.post("/api/session", { data: bia })
  const id = (
    await (await page.request.post("/api/projects", { data: { name: `CA1 ${Date.now()}` } })).json()
  ).id
  await page.goto(`/p/${id}`)
  await expect(page.getByLabel("Nova task")).toBeFocused()

  await page.keyboard.type("Corrigir login @ana") // interaction 1: typing + Enter counts as one
  await page.keyboard.press("Enter")
  await page.keyboard.press("Escape") // interaction 2: focus the new task
  await expect(card(page, 1)).toBeFocused()
  await page.keyboard.press("3") // interaction 3: move to Concluído

  await expect(column(page, "Concluído").getByRole("link")).toHaveText(/#1\s*Corrigir login$/)
  await expect(column(page, "Concluído").getByRole("button", { name: /^Responsável: Ana/ })).toBeVisible()
  await page.reload()
  await expect(column(page, "Concluído").getByRole("button", { name: /^Responsável: Ana/ })).toBeVisible()
  const task = await (await page.request.get(`/api/projects/${id}/tasks/1`)).json()
  expect(task).toMatchObject({ status: "done", title: "Corrigir login" })
  expect(task.versionId).not.toBeNull()
})

test("CA5 R6 'Ajustar CSS @ANA @fulano' keeps @fulano in the title and assigns Ana", async ({ page }) => {
  await open(page, "CA5")
  await page.keyboard.type("Ajustar CSS @ANA @fulano")
  await page.keyboard.press("Enter")
  await expect(column(page, "A fazer").getByRole("link")).toHaveText(/#1\s*Ajustar CSS @fulano$/)
  await expect(column(page, "A fazer").getByRole("button", { name: /^Responsável: Ana/ })).toBeVisible()
})

test("R7 autocomplete: @ opens the people list, Tab completes, Esc closes only the list", async ({
  page,
}) => {
  await open(page, "Autocomplete")
  await registerMember(page, "Carla")
  await page.reload()
  const input = page.getByLabel("Nova task")
  await expect(input).toBeFocused()
  await page.keyboard.type("Revisar @c")
  const list = page.getByRole("listbox", { name: "Pessoas" })
  await expect(list.getByRole("option")).toHaveText([/Carla/])
  await page.keyboard.press("Tab")
  await expect(input).toHaveValue("Revisar @carla ")
  await expect(list).toBeHidden()

  // Esc closes the popover and keeps the text; the next Esc clears the input.
  await input.fill("Outra @")
  await expect(list).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(list).toBeHidden()
  await expect(input).toHaveValue("Outra @")

  // Enter on a partial handle completes it; the arrows choose; a second Enter creates the task.
  await input.fill("Pagar @ca")
  await page.keyboard.press("Enter")
  await expect(input).toHaveValue("Pagar @carla ")
  await page.keyboard.press("Enter")
  await expect(column(page, "A fazer").getByRole("link")).toHaveText(/#1\s*Pagar$/)
  await expect(column(page, "A fazer").getByRole("button", { name: /^Responsável: Carla/ })).toBeVisible()
})

test("CA6 R8 one click on the empty avatar assigns me; the avatar then offers the people list and Ninguém", async ({
  page,
}) => {
  await open(page, "CA6")
  await registerMember(page, "Davi")
  await page.reload()
  await quick(page, "Sem dono")
  const empty = column(page, "A fazer").getByRole("button", { name: "Atribuir a mim" })
  await empty.click() // the single click
  await expect(column(page, "A fazer").getByRole("button", { name: /^Responsável: Ana/ })).toBeVisible()
  await expect(page).toHaveURL(/\/p\/\d+$/) // the panel did not open

  const avatar = column(page, "A fazer").getByRole("button", { name: /^Responsável:/ })
  await avatar.click()
  await page.getByRole("menuitemradio", { name: /Davi/ }).click()
  await expect(column(page, "A fazer").getByRole("button", { name: /^Responsável: Davi/ })).toBeVisible()
  await avatar.click()
  await page.getByRole("menuitemradio", { name: "Ninguém" }).click()
  await expect(empty).toBeVisible()

  // Keyboard: `a` takes the task, `a` again lets it go.
  await card(page, 1).focus()
  await page.keyboard.press("a")
  await expect(column(page, "A fazer").getByRole("button", { name: /^Responsável: Ana/ })).toBeVisible()
  await expect(card(page, 1)).toBeFocused()
  await page.keyboard.press("a")
  await expect(empty).toBeVisible()
})

test("CA9 R9 a title-only task shows no optional field until '+' is clicked; filled ones persist", async ({
  page,
}) => {
  const id = await open(page, "CA9")
  await quick(page, "Só o título")
  await expect(card(page, 1)).toBeVisible()
  await expect(page.locator("[data-chip]")).toHaveCount(0)

  await card(page, 1).press("Enter")
  const panel = page.getByRole("dialog", { name: "Task #1" })
  await expect(panel).toBeVisible()
  for (const name of ["+ Descrição", "+ Prioridade", "+ Prazo"]) {
    await expect(panel.getByRole("button", { name })).toBeVisible()
  }
  await expect(panel.getByRole("textbox", { name: "Descrição" })).toHaveCount(0)
  await expect(panel.getByRole("group", { name: "Prioridade" })).toHaveCount(0)
  await expect(panel.getByLabel("Prazo", { exact: true })).toHaveCount(0)

  await panel.getByRole("button", { name: "+ Prioridade" }).click()
  await panel.getByRole("button", { name: "Alta" }).click()
  await panel.getByRole("button", { name: "+ Prazo" }).click()
  await panel.getByLabel("Prazo", { exact: true }).fill("2020-01-15")
  await panel.getByRole("button", { name: "+ Descrição" }).click()
  await panel.getByRole("textbox", { name: "Descrição" }).fill("Detalhes da task")
  await panel.getByRole("textbox", { name: "Descrição" }).blur()
  await expect(card(page, 1)).toContainText("Alta")
  await expect(page.locator("[data-chip=due]")).toHaveAttribute("data-overdue", "true")

  await page.reload()
  const again = page.getByRole("dialog", { name: "Task #1" })
  await expect(again.getByRole("textbox", { name: "Descrição" })).toHaveValue("Detalhes da task")
  await expect(again.getByRole("button", { name: "Alta" })).toHaveAttribute("aria-pressed", "true")
  await expect(again.getByLabel("Prazo", { exact: true })).toHaveValue("2020-01-15")
  expect(await (await page.request.get(`/api/projects/${id}/tasks/1`)).json()).toMatchObject({
    description: "Detalhes da task",
    priority: "high",
    dueDate: "2020-01-15",
  })

  // Clearing a field takes it (and its chip) away again.
  await again.getByRole("button", { name: "Limpar prioridade" }).click()
  await expect(again.getByRole("button", { name: "+ Prioridade" })).toBeVisible()
  await expect(page.locator("[data-chip=priority]")).toHaveCount(0)
})

test("R5 R9 the panel edits the title (Enter saves, Esc cancels), moves the task and assigns it", async ({
  page,
}) => {
  await open(page, "Painel2")
  await quick(page, "Título velho")
  await card(page, 1).press("Enter")
  const panel = page.getByRole("dialog", { name: "Task #1" })
  const title = panel.getByLabel("Título")

  await title.fill("Rascunho")
  await page.keyboard.press("Escape")
  await expect(title).toHaveValue("Título velho")
  await expect(panel).toBeVisible()

  await title.fill("Título novo")
  await page.keyboard.press("Enter")
  await expect(card(page, 1)).toContainText("Título novo")

  await panel.getByRole("button", { name: "Fazendo" }).click()
  await expect(column(page, "Fazendo").getByRole("link")).toHaveText(/#1\s*Título novo/)
  await expect(panel.getByRole("button", { name: "Fazendo" })).toHaveAttribute("aria-pressed", "true")
  await expect(panel.getByRole("listitem")).toHaveText([/Criada em A fazer/, /A fazer → Fazendo/])

  await panel.getByRole("button", { name: "Ninguém" }).click()
  await page.getByRole("menuitemradio", { name: /Ana/ }).click()
  await expect(panel.getByRole("button", { name: "Ana" })).toBeVisible()
  await expect(column(page, "Fazendo").getByRole("button", { name: /^Responsável: Ana/ })).toBeVisible()
})

test("CA10 R36 R37 R38 bury (#) and undo, bury from the panel, resurrect, delete with confirmation", async ({
  page,
}) => {
  const id = await open(page, "CA10")
  await quick(page, "Abandonada")
  await quick(page, "Fica aqui")
  await expect(card(page, 2)).toBeVisible()
  await page.getByLabel("Nova task").press("Escape")
  await expect(card(page, 2)).toBeFocused()
  await page.keyboard.press("2") // #2 in Fazendo, so "same column" is checked on the way back
  await expect(column(page, "Fazendo").locator('[data-number="2"]')).toBeFocused()

  await page.keyboard.press("#")
  await expect(card(page, 2)).toHaveCount(0)
  const toast = page.getByRole("status").filter({ hasText: "enterrada" })
  await expect(toast).toContainText("#2 enterrada")
  const graveyard = page.getByRole("button", { name: /^Cemitério/ })
  await expect(graveyard).toContainText("1")
  await toast.getByRole("button", { name: "Desfazer" }).click()
  await expect(column(page, "Fazendo").locator('[data-number="2"]')).toBeVisible()
  await expect(graveyard).toContainText("0")

  // Bury from the panel.
  await card(page, 2).press("Enter")
  await page.getByRole("dialog", { name: "Task #2" }).getByRole("button", { name: "Enterrar" }).click()
  await expect(card(page, 2)).toHaveCount(0)
  await expect(page).toHaveURL(new RegExp(`/p/${id}$`))
  await expect(graveyard).toContainText("1")

  await graveyard.click()
  const drawer = page.getByRole("dialog", { name: "Cemitério" })
  await expect(drawer.getByRole("listitem")).toHaveText([/#2.*Fazendo/])
  await drawer.getByRole("button", { name: "Ressuscitar" }).click()
  await expect(drawer.getByText("Nada enterrado")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(column(page, "Fazendo").locator('[data-number="2"]')).toBeVisible() // same column

  await column(page, "Fazendo").locator('[data-number="2"]').focus()
  await page.keyboard.press("#")
  await graveyard.click()
  await drawer.getByRole("button", { name: "Excluir" }).click()
  const confirm = page.getByRole("alertdialog", { name: "Confirmar exclusão" })
  await confirm.getByRole("button", { name: "Cancelar" }).click()
  await expect(drawer.getByRole("listitem")).toHaveCount(1)
  await drawer.getByRole("button", { name: "Excluir" }).click()
  await confirm.getByRole("button", { name: "Excluir" }).click()
  await expect(drawer.getByText("Nada enterrado")).toBeVisible()
  expect((await page.request.get(`/api/projects/${id}/tasks/2`)).status()).toBe(404)
  await page.keyboard.press("Escape")
  await page.reload()
  await expect(page.getByRole("button", { name: /^Cemitério/ })).toContainText("0")
})

test("R39 the settings popover renames the project and persists the ghosts flag", async ({ page }) => {
  const id = await open(page, "Config")
  await page.getByRole("button", { name: "Configurações do projeto" }).click()
  const name = page.getByLabel("Nome do projeto")
  await name.fill("Renomeado")
  await page.keyboard.press("Enter")
  await expect(page.getByRole("heading", { name: "Renomeado" })).toBeVisible()
  // Saving closes the popover; reopening before it closes would toggle it shut instead.
  await expect(name).toBeHidden()

  await page.getByRole("button", { name: "Configurações do projeto" }).click()
  const flag = page.getByLabel("Remover fantasmas das métricas")
  await expect(flag).not.toBeChecked()
  await flag.check()
  await expect(flag).toBeChecked()
  await page.keyboard.press("Escape")
  await page.reload()
  await page.getByRole("button", { name: "Configurações do projeto" }).click()
  await expect(page.getByLabel("Remover fantasmas das métricas")).toBeChecked()
  expect(await (await page.request.get(`/api/projects/${id}/board`)).json()).toMatchObject({
    project: { name: "Renomeado", ghostsInMetrics: false },
  })
})

test("R34 invite end to end: admin copies the link, the guest creates an account, the link works once", async ({
  page,
  browser,
}) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"])
  await open(page, "Convite")
  await page.getByRole("button", { name: "Convidar" }).click()
  await expect(page.getByRole("status").filter({ hasText: "Link de convite copiado" })).toBeVisible()
  const link = await page.evaluate(() => navigator.clipboard.readText())
  expect(link).toMatch(/\/convite\/[\w-]{43}$/)

  const guest = await browser.newContext()
  const g = await guest.newPage()
  await g.goto(link)
  await g.getByLabel("Nome").fill("Elisa Prado")
  await g.getByLabel("Email").fill("elisa@example.com")
  await g.getByLabel("Senha").fill("curta")
  await g.getByRole("button", { name: "Criar e entrar" }).click()
  await expect(g).toHaveURL(/\/convite\//) // the browser refuses the short password
  await g.getByLabel("Senha").fill(password)
  await g.getByRole("button", { name: "Criar e entrar" }).click()
  await expect(g.getByRole("heading", { name: "Projetos" })).toBeVisible()
  // A member does not get the invite button.
  await expect(g.getByRole("button", { name: "Convidar" })).toHaveCount(0)

  const second = await guest.newPage()
  await second.context().clearCookies()
  await second.goto(link)
  await expect(second.getByRole("alert")).toContainText("expirou ou já foi usado")
  await guest.close()
})

test("handle edit from the header avatar: conflict shows a message, a free handle is mentionable", async ({
  page,
}) => {
  await open(page, "Perfil")
  await registerMember(page, "Fabio")
  await page.reload()
  await page.getByRole("button", { name: "Perfil" }).click()
  const handle = page.getByLabel("Handle (@)")
  await handle.fill("FABIO")
  await page.keyboard.press("Enter")
  await expect(page.getByRole("alert")).toContainText("já está em uso")
  await handle.fill("chefe")
  await page.keyboard.press("Enter")
  await expect(page.getByLabel("Handle (@)")).toBeHidden()

  await quick(page, "Para a chefe @chefe")
  await expect(column(page, "A fazer").getByRole("link")).toHaveText(/#1\s*Para a chefe$/)
  await expect(column(page, "A fazer").getByRole("button", { name: /^Responsável: Ana/ })).toBeVisible()
  expect(admin.name).toBe("Ana")
})

test("CA7 R31 two browsers on the same board: A creates and moves a task, B sees both within 1 s", async ({
  page,
  browser,
}) => {
  const id = await open(page, "CA7")
  const other = await browser.newContext()
  const b = await other.newPage()
  await other.request.post("/api/session", { data: admin })
  await b.goto(`/p/${id}`)
  await expect(b.getByLabel("Nova task")).toBeFocused()
  await expect(column(b, "A fazer")).toBeVisible()
  await b.waitForTimeout(300) // the event stream is connected

  await quick(page, "Tempo real")
  await expect(column(page, "A fazer").getByRole("link")).toHaveText(/#1/) // A's action is confirmed
  await expect(column(b, "A fazer").getByRole("link")).toBeVisible({ timeout: 1000 })

  await card(page, 1).focus()
  await page.keyboard.press("2")
  await expect(column(page, "Fazendo").getByRole("link")).toBeVisible()
  await expect(column(b, "Fazendo").getByRole("link")).toBeVisible({ timeout: 1000 })
  await expect(column(b, "A fazer").getByRole("link")).toHaveCount(0, { timeout: 1000 })

  // Panel edits travel too: B has the panel open while A renames the task.
  await b.goto(`/p/${id}/t/1`)
  await expect(b.getByRole("dialog", { name: "Task #1" }).getByLabel("Título")).toHaveValue("Tempo real")
  await page.request.patch(`/api/projects/${id}/tasks/1`, { data: { title: "Renomeada por A" } })
  await expect(b.getByRole("dialog", { name: "Task #1" }).getByLabel("Título")).toHaveValue(
    "Renomeada por A",
    {
      timeout: 1000,
    },
  )
  await other.close()
})

test("R31 an event from another browser waits while a card is being dragged, then applies", async ({
  page,
  browser,
}) => {
  const id = await open(page, "DragWait")
  await quick(page, "Arrastando")
  await expect(card(page, 1)).toBeVisible()
  const other = await browser.newContext()
  await other.request.post("/api/session", { data: admin })
  await page.waitForTimeout(300)

  const source = (await card(page, 1).boundingBox())!
  await page.mouse.move(source.x + 20, source.y + 20)
  await page.mouse.down()
  await page.mouse.move(source.x + 40, source.y + 40, { steps: 4 })
  await other.request.post(`/api/projects/${id}/tasks`, { data: { title: "Remota" } })
  await page.waitForTimeout(800)
  await expect(card(page, 2)).toHaveCount(0) // not applied under the pointer
  await page.mouse.up()
  await expect(card(page, 2)).toBeVisible({ timeout: 2000 })
  await other.close()
})

test("R33 after the stream drops and reconnects the board catches up", async ({ page }) => {
  const id = await open(page, "Reconecta")
  await page.waitForTimeout(300)
  await page.context().setOffline(true)
  await page.waitForTimeout(300)
  // Created behind the tab's back: the SSE event is lost while offline.
  const other = await page.context().browser()?.newContext()
  await other?.request.post("/api/session", { data: admin })
  await other?.request.post(`/api/projects/${id}/tasks`, { data: { title: "Perdida" } })
  await other?.close()
  await page.context().setOffline(false)
  await expect(card(page, 1)).toBeVisible({ timeout: 10_000 })
})
