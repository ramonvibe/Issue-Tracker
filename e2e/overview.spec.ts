import { expect, type Page, test } from "@playwright/test"
import postgres from "postgres"
import { registerMember, signInWithProject } from "./helpers.ts"

const create = async (page: Page, project: number, title: string) =>
  (
    (await (await page.request.post(`/api/projects/${project}/tasks`, { data: { title } })).json()) as {
      number: number
    }
  ).number
const move = (page: Page, project: number, n: number, status: string) =>
  page.request.post(`/api/projects/${project}/tasks/${n}/move`, { data: { status } })
const row = (page: Page, project: number, n: number) => page.locator(`[data-row="${project}-${n}"]`)

test("R43 the header links reach both pages and stay on one line at 390px", async ({ page }) => {
  await signInWithProject(page, "Cabeçalho")
  await page.goto("/")
  const nav = page.getByRole("navigation", { name: "Páginas" })
  await expect(nav.getByRole("link", { name: "Projetos" })).toHaveAttribute("aria-current", "page")
  await nav.getByRole("link", { name: "Todas as tasks" }).click()
  await expect(page).toHaveURL(/\/tasks$/)
  await expect(page.getByRole("heading", { name: "Todas as tasks" })).toBeVisible()
  await expect(nav.getByRole("link", { name: "Todas as tasks" })).toHaveAttribute("aria-current", "page")
  await nav.getByRole("link", { name: "Minhas tasks" }).click()
  await expect(page).toHaveURL(/\/minhas$/)
  await expect(page.getByRole("heading", { name: "Minhas tasks" })).toBeVisible()
  await nav.getByRole("link", { name: "Projetos" }).click()
  await expect(page).toHaveURL(/\/$/)

  await page.setViewportSize({ width: 390, height: 844 })
  for (const path of ["/", "/tasks", "/minhas"]) {
    await page.goto(path)
    await expect(nav).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  }
  await expect(nav).toContainText("Projetos")
  await expect(nav).toContainText("Todas")
  await expect(nav).toContainText("Minhas")
})

test("R43 R44 /tasks groups the tasks by project under the dashboard; a row opens the panel on its board", async ({
  page,
}) => {
  const one = await signInWithProject(page, "Grupo A")
  const two = await signInWithProject(page, "Grupo B")
  const a = await create(page, one, "Tarefa do A #alfa")
  const b = await create(page, two, "Tarefa do B")
  await move(page, two, b, "doing")
  const c = await create(page, two, "Concluída do B")
  await move(page, two, c, "done")

  await page.goto("/tasks")
  for (const label of ["WIP", "Concluídas", "Lead time", "Cycle time", "Esforço total"]) {
    await expect(page.getByRole("heading", { name: new RegExp(`^${label}`) })).toBeVisible()
  }
  await expect(page.getByRole("heading", { name: "Tempo por projeto" })).toBeVisible()
  await expect(page.getByRole("heading", { name: "Tempo por task" })).toBeVisible()
  const groupA = page.locator(`[data-project="${one}"]`)
  const groupB = page.locator(`[data-project="${two}"]`)
  await expect(groupA.locator("[data-row]")).toHaveCount(1)
  await expect(groupA).toContainText("Tarefa do A")
  await expect(groupA).toContainText("#alfa")
  await expect(groupA.getByRole("link", { name: "Abrir board" })).toHaveAttribute("href", `/p/${one}`)
  // Fazendo first, then Concluído (with the version chip).
  await expect(groupB.locator("[data-row]")).toHaveText([/Tarefa do B/, /Concluída do B/])
  await expect(groupB.locator("[data-row]").nth(1).locator('[data-chip="version"]')).toBeVisible()

  // The filter is client-side: title, tag or number.
  await page.getByLabel("Filtrar tasks").fill("#alfa")
  await expect(groupB).toHaveCount(0)
  await expect(groupA).toBeVisible()
  await page.getByLabel("Filtrar tasks").fill("")

  await row(page, two, b).click()
  await expect(page).toHaveURL(new RegExp(`/p/${two}/t/${b}$`))
  await expect(page.getByRole("dialog", { name: `Task #${b}` })).toBeVisible()
  expect(a).toBe(1)
})

test("R43 R44 /minhas lists only my tasks and projects", async ({ page }) => {
  const id = await signInWithProject(page, "Minhas")
  await registerMember(page, "Gabi")
  await page.request.post("/api/session", {
    data: { email: "ana@example.com", password: "senha-segura-123" },
  })
  await create(page, id, "Minha tarefa @ana")
  await create(page, id, "Tarefa da Gabi @gabi")
  const other = await signInWithProject(page, "Só da Gabi")
  await create(page, other, "Outra da Gabi @gabi")

  await page.goto("/minhas")
  await expect(page.getByText("Minha tarefa")).toBeVisible()
  await expect(page.getByText("Tarefa da Gabi")).toHaveCount(0)
  await expect(page.locator(`[data-project="${other}"]`)).toHaveCount(0)
  await expect(page.locator(`[data-project-effort="${other}"]`)).toHaveCount(0)
  await page.goto("/tasks")
  await expect(page.getByText("Tarefa da Gabi")).toBeVisible()
})

test("R44 R45 'Tempo por projeto' is ordered by effort, not by name", async ({ page }) => {
  // Names sort Alfa < Zeta, but Zeta gets the larger effort (set in the history, since real stints take ms).
  const zeta = await signInWithProject(page, "Zeta esforço")
  const alfa = await signInWithProject(page, "Alfa esforço")
  const bigTask = await create(page, zeta, "Trabalho longo")
  await move(page, zeta, bigTask, "doing")
  await move(page, zeta, bigTask, "done")
  const smallTask = await create(page, alfa, "Trabalho curto")
  await move(page, alfa, smallTask, "doing")
  await move(page, alfa, smallTask, "done")

  const sql = postgres(
    process.env.E2E_DATABASE_URL ?? "postgres://horizonte:horizonte@127.0.0.1:5434/horizonte_e2e",
  )
  const stint = async (project: number, n: number, from: string, to: string) => {
    const [task] = await sql`select id from tasks where project_id = ${project} and number = ${n}`
    const trs = await sql`select id from task_transitions where task_id = ${task?.id} order by id`
    const start = new Date(from).getTime()
    const at = [start - 3_600_000, start, new Date(to).getTime()]
    for (const [i, t] of trs.entries())
      await sql`update task_transitions set at = ${new Date(at[i] ?? start)} where id = ${t.id}`
  }
  try {
    await stint(zeta, bigTask, "2026-10-05T12:00:00Z", "2026-10-07T15:00:00Z") // 22h of business time
    await stint(alfa, smallTask, "2026-10-05T12:00:00Z", "2026-10-05T13:00:00Z") // 1h
  } finally {
    await sql.end()
  }

  await page.goto("/tasks")
  const list = page.getByRole("region", { name: "Tempo por projeto" })
  await expect(list.locator(`[data-project-effort="${zeta}"]`)).toBeVisible()
  const ids = await list
    .locator("[data-project-effort]")
    .evaluateAll((els) => els.map((el) => Number(el.getAttribute("data-project-effort"))))
  expect(ids.indexOf(zeta)).toBeGreaterThanOrEqual(0)
  expect(ids.indexOf(zeta)).toBeLessThan(ids.indexOf(alfa))
  await expect(list.locator(`[data-project-effort="${zeta}"]`)).toContainText("22h")
  await expect(list.locator(`[data-project-effort="${alfa}"]`)).toContainText("1h")
  await expect(list.locator(`[data-project-effort="${alfa}"]`)).toContainText("mediana do cycle time 1h")
  const tasks = page.getByRole("region", { name: "Tempo por task" })
  await expect(tasks.getByRole("listitem").first()).toContainText("Trabalho longo")
  await expect(tasks.getByRole("listitem").first()).toContainText("22h")
})
