import { expect, test } from "@playwright/test"
import { signInWithProject } from "./helpers.ts"

// A real 1×1 PNG, so the browser actually decodes it.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
)

test("R47 a foto enviada no perfil aparece no cabeçalho e nos cards da pessoa; remover volta às iniciais", async ({
  page,
}) => {
  const id = await signInWithProject(page, "Foto")
  await page.request.post(`/api/projects/${id}/tasks`, { data: { title: "Minha task @ana" } })
  await page.goto(`/p/${id}`)
  const card = page.locator('[data-number="1"]')
  await expect(card.locator("img")).toHaveCount(0)

  await page.getByRole("button", { name: "Perfil" }).click()
  await page
    .getByLabel("Adicionar foto")
    .setInputFiles({ name: "eu.png", mimeType: "image/png", buffer: PNG })
  await expect(page.getByText("Trocar foto")).toBeVisible()

  const loaded = (img: ReturnType<typeof page.locator>) =>
    expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
  await loaded(card.locator("img"))
  await loaded(page.getByRole("button", { name: "Perfil" }).locator("img"))

  await page.getByRole("button", { name: "Remover foto" }).click()
  await expect(page.getByText("Adicionar foto")).toBeVisible()
  await expect(card.locator("img")).toHaveCount(0)
})

test("R47 arquivo que não é imagem mostra o erro e não troca a foto", async ({ page }) => {
  await signInWithProject(page, "Foto ruim")
  await page.goto("/")
  await page.getByRole("button", { name: "Perfil" }).click()
  await page
    .getByLabel("Adicionar foto")
    .setInputFiles({ name: "x.png", mimeType: "image/png", buffer: Buffer.from("<svg/>") })
  await expect(page.getByRole("alert")).toContainText("PNG, JPEG, GIF ou WebP")
  await expect(page.getByText("Adicionar foto")).toBeVisible()
})
