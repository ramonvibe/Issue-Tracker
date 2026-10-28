import { expect, test } from "@playwright/test"
import { signInWithProject } from "./helpers.ts"

const theme = (page: import("@playwright/test").Page) =>
  page.evaluate(() => document.documentElement.dataset.theme)

test("R46 the login page renders with the theme and the toggle persists across reloads", async ({
  browser,
}) => {
  const context = await browser.newContext({ colorScheme: "dark" })
  const page = await context.newPage()
  await page.goto("/login")
  // No stored choice: follows the system, before any React code runs.
  await expect(page.getByLabel("Email")).toBeVisible()
  expect(await theme(page)).toBe("dark")
  await expect(page.locator("html")).toHaveCSS("color-scheme", "dark")
  const toggle = page.getByRole("button", { name: "Tema claro" })
  await expect(toggle).toHaveAttribute("aria-pressed", "true")
  await toggle.click()
  expect(await theme(page)).toBe("light")
  await expect(page.locator("html")).toHaveCSS("color-scheme", "light")
  await expect(page.getByRole("button", { name: "Tema escuro" })).toHaveAttribute("aria-pressed", "false")
  await page.reload()
  expect(await theme(page)).toBe("light") // the stored choice beats the system
  await context.close()
})

test("R46 the header toggle switches the theme, survives a reload, and follows the system until chosen", async ({
  page,
}) => {
  const id = await signInWithProject(page, "Tema")
  await page.emulateMedia({ colorScheme: "light" })
  await page.goto(`/p/${id}`)
  await expect(page.getByLabel("Nova task")).toBeFocused()
  expect(await theme(page)).toBe("light")

  // Without a stored choice the system decides, live.
  await page.emulateMedia({ colorScheme: "dark" })
  await expect.poll(() => theme(page)).toBe("dark")
  await page.emulateMedia({ colorScheme: "light" })
  await expect.poll(() => theme(page)).toBe("light")

  const header = page.locator("header")
  await header.getByRole("button", { name: "Tema escuro" }).click()
  expect(await theme(page)).toBe("dark")
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(5, 6, 11)")
  // R46: the header has no background of its own; the space backdrop shows through.
  await expect(page.locator("header")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)")

  await page.reload()
  expect(await theme(page)).toBe("dark")
  // Once chosen, the system no longer overrides it.
  await page.emulateMedia({ colorScheme: "light" })
  expect(await theme(page)).toBe("dark")
  await page.locator("header").getByRole("button", { name: "Tema claro" }).click()
  expect(await theme(page)).toBe("light")
  await page.reload()
  expect(await theme(page)).toBe("light")
})
