import type { Page } from "@playwright/test"

export const admin = { name: "Ana", email: "ana@example.com", password: "senha-segura-123" }

// Signs in through the API (creating the admin on a fresh database) and creates a project, so tests
// stay independent and can be repeated against the same database. Returns the project id.
export async function signInWithProject(page: Page, name: string) {
  const setup = await page.request.post("/api/setup", { data: admin })
  if (setup.status() === 409) await page.request.post("/api/session", { data: admin })
  const project = await page.request.post("/api/projects", { data: { name: `${name} ${Date.now()}` } })
  return ((await project.json()) as { id: number }).id
}

export const column = (page: Page, name: string) => page.getByRole("region", { name: new RegExp(`^${name}`) })
