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
    "Corrigir login com SSO @ana",
    "Página de preços",
    `Exportar relatório em CSV @bruno`,
    "Cache do board no service worker",
    `Revisar textos do onboarding @bruno`,
    "Ajustar contraste do modo escuro @ana",
    "Atalho para duplicar task",
    "Migrar fila de emails",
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
        colorScheme: scheme,
        viewport,
        storageState: await page.context().storageState(),
      })
      const p = await context.newPage()
      await p.goto(`/p/${id}`)
      await p.getByText("Página de preços").waitFor()
      await p.screenshot({ path: `${dir}/board-${scheme}-${name}.png`, fullPage: name === "mobile" })
      await p.goto(`/p/${id}?v=all`)
      await p.getByText("Página de preços").waitFor()
      await p.screenshot({ path: `${dir}/board-all-${scheme}-${name}.png`, fullPage: name === "mobile" })
      await p.goto(`/p/${id}/t/1`)
      await p.getByRole("dialog").first().waitFor()
      await p.screenshot({ path: `${dir}/panel-${scheme}-${name}.png` })
      await p.goto(`/p/${id}/metricas?v=all`)
      await p.getByText("Throughput").waitFor()
      await p.screenshot({ path: `${dir}/metrics-${scheme}-${name}.png`, fullPage: true })
      await context.close()
    }
  }
})
