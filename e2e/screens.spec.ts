import { test } from "@playwright/test"
import { registerMember, signInWithProject } from "./helpers.ts"

// Visual review only: SCREENS=<dir> pnpm e2e screens saves board/panel/metrics in light, dark and mobile.
const dir = process.env.SCREENS
test.skip(!dir, "set SCREENS=<dir> to capture screenshots")

test("capturas para revisão visual", async ({ page, browser }) => {
  const id = await signInWithProject(page, "Plataforma Web")
  await registerMember(page, "Bruno")
  await page.request.post("/api/session", {
    data: { email: "ana@example.com", password: "senha-segura-123" },
  })
  const base = `/api/projects/${id}`
  const post = (path: string, data: object = {}) => page.request.post(`${base}${path}`, { data })
  const move = (n: number, status: string) => post(`/tasks/${n}/move`, { status })
  const titles = [
    "Corrigir login com SSO @ana #bug #auth",
    "Página de preços #ui",
    `Exportar relatório em CSV @bruno #backend`,
    "Cache do board no service worker #bug #performance #offline",
    `Revisar textos do onboarding @bruno`,
    "Ajustar contraste do modo escuro @ana #ui",
    "Atalho para duplicar task",
    "Migrar fila de emails #backend",
  ]
  for (const title of titles) await post("/tasks", { title })
  await page.request.patch(`${base}/tasks/2`, { data: { priority: "high", dueDate: "2026-10-20" } })
  await page.request.patch(`${base}/tasks/4`, { data: { priority: "medium" } })
  for (const n of [1, 3]) await move(n, "done")
  await post("/versions/close", { name: "v1.0" })
  await move(1, "doing") // reopened: leaves a ghost in v1.0
  for (const n of [1, 5, 6]) await move(n, "done")
  for (const n of [2, 4]) await move(n, "doing")

  for (const scheme of ["light", "dark"] as const) {
    for (const [name, viewport] of [
      ["desktop", { width: 1440, height: 900 }],
      ["mobile", { width: 390, height: 844 }],
    ] as const) {
      const context = await browser.newContext({
        viewport,
        storageState: await page.context().storageState(),
      })
      // The theme comes from the stored choice, as when a person uses the toggle.
      await context.addInitScript((t) => localStorage.setItem("theme", t), scheme)
      const p = await context.newPage()
      await p.goto(`/p/${id}`)
      await p.getByText("Página de preços").waitFor()
      await p.screenshot({ path: `${dir}/board-${scheme}-${name}.png`, fullPage: name === "mobile" })
      await p.goto(`/p/${id}?v=all`)
      await p.getByText("Página de preços").waitFor()
      await p.screenshot({ path: `${dir}/board-all-${scheme}-${name}.png`, fullPage: name === "mobile" })
      await p.goto(`/p/${id}?tag=bug`)
      await p.getByRole("button", { name: "Limpar filtro #bug" }).waitFor()
      await p.screenshot({ path: `${dir}/board-filter-${scheme}-${name}.png`, fullPage: name === "mobile" })
      await p.getByLabel("Nova task").fill("Nova #b")
      await p.getByRole("listbox", { name: "Tags" }).waitFor()
      await p.screenshot({ path: `${dir}/board-autocomplete-${scheme}-${name}.png` })
      await p.goto(`/p/${id}/t/1`)
      await p.getByRole("dialog").first().waitFor()
      await p.screenshot({ path: `${dir}/panel-${scheme}-${name}.png` })
      await p.goto(`/p/${id}/metricas?v=all`)
      await p.getByText("Throughput").waitFor()
      await p.screenshot({ path: `${dir}/metrics-${scheme}-${name}.png`, fullPage: true })
      for (const [path, heading] of [
        ["/tasks", "Todas as tasks"],
        ["/minhas", "Minhas tasks"],
      ] as const) {
        await p.goto(path)
        await p.getByRole("heading", { name: heading }).waitFor()
        await p.getByText("Tempo por projeto").waitFor()
        await p.screenshot({ path: `${dir}/${path.slice(1)}-${scheme}-${name}.png`, fullPage: true })
      }
      await p.goto("/")
      await p.getByRole("heading", { name: "Projetos" }).waitFor()
      await p.screenshot({ path: `${dir}/projects-${scheme}-${name}.png` })
      await context.close()

      const guest = await browser.newContext({ viewport })
      await guest.addInitScript((t) => localStorage.setItem("theme", t), scheme)
      const login = await guest.newPage()
      await login.goto("/login")
      await login.getByLabel("Email").waitFor()
      await login.screenshot({ path: `${dir}/login-${scheme}-${name}.png` })
      await guest.close()
    }
  }
})
