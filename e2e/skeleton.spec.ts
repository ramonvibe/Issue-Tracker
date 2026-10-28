import { expect, test } from "@playwright/test"

import { admin, column } from "./helpers.ts"

test.describe
  .serial("skeleton", () => {
    test("first visit sets up the admin, creates a project with Enter and lands on the empty board", async ({
      page,
    }) => {
      await page.goto("/")
      await expect(page).toHaveURL(/\/login$/)
      await page.getByLabel("Nome").fill(admin.name)
      await page.getByLabel("Email").fill(admin.email)
      await page.getByLabel("Senha").fill(admin.password)
      await page.getByRole("button", { name: "Criar e entrar" }).click()

      await expect(page.getByRole("heading", { name: "Projetos" })).toBeVisible()
      await expect(page.locator("header svg use[href='#bh-mark']")).toBeVisible()
      await expect(page.locator("header")).toContainText("Horizonte")
      await page.getByLabel("Novo projeto").fill("Plataforma")
      await page.keyboard.press("Enter")

      await expect(page).toHaveURL(/\/p\/\d+$/)
      await expect(page.getByRole("heading", { name: "Plataforma" })).toBeVisible()
      for (const name of ["A fazer", "Fazendo", "Concluído"]) await expect(column(page, name)).toBeVisible()
      // R13: the Concluído column shows the open version.
      await expect(column(page, "Concluído")).toContainText("v1")
      await expect(column(page, "A fazer")).toContainText("Nada a fazer")
      // The board opens ready to type.
      await expect(page.getByLabel("Nova task")).toBeFocused()
      await expect(page.getByLabel("Nova task")).toHaveAttribute(
        "placeholder",
        "Nova task… @pessoa para atribuir",
      )
    })

    test("login rejects a wrong password and accepts the right one; deep links and logout work", async ({
      page,
    }) => {
      await page.goto("/")
      await expect(page).toHaveURL(/\/login$/)
      await page.getByLabel("Email").fill(admin.email)
      await page.getByLabel("Senha").fill("senha-errada-123")
      await page.getByRole("button", { name: "Entrar" }).click()
      await expect(page.getByRole("alert")).toHaveText("Email ou senha inválidos")

      await page.getByLabel("Senha").fill(admin.password)
      await page.getByRole("button", { name: "Entrar" }).click()
      await expect(page.getByRole("heading", { name: "Projetos" })).toBeVisible()
      await page.getByRole("link", { name: /Plataforma/ }).click()
      await expect(page).toHaveURL(/\/p\/\d+$/)
      await page.reload()
      await expect(page.getByRole("heading", { name: "Plataforma" })).toBeVisible()

      await page.getByRole("button", { name: "Sair" }).click()
      await expect(page).toHaveURL(/\/login$/)
      await page.goto("/p/1")
      await expect(page).toHaveURL(/\/login$/)
    })
  })
