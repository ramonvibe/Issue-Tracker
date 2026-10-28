import { expect, test } from "@playwright/test"
import { column, signInWithProject } from "./helpers.ts"

test.use({ reducedMotion: "no-preference" })

// VORTEX_SHOTS=<dir> also saves frames of the effect, stepping a fake clock so they are deterministic.
const shots = process.env.VORTEX_SHOTS

test("entrar em Concluído toca o vórtice 3D sobre o card", async ({ page }) => {
  if (shots) await page.clock.install()
  const id = await signInWithProject(page, "VORTEX")
  await page.goto(`/p/${id}`)
  if (shots) await page.clock.resume()
  await expect(page.getByLabel("Nova task")).toBeFocused()
  await page.keyboard.type("Atravessar o horizonte")
  await page.keyboard.press("Enter")
  await page.keyboard.press("Escape")
  await expect(page.locator('[data-number="1"]')).toBeFocused()
  await page.waitForTimeout(2000) // let the idle preload fetch three.js
  if (shots) await page.clock.pauseAt(Date.now() + 5000)
  await page.keyboard.press("3")
  await expect(column(page, "Concluído").getByRole("link")).toBeVisible()
  // three.js is fetched on demand; on a loaded CI box that can take a while.
  await expect(page.locator("canvas[data-effect=vortex]")).toHaveCount(1, { timeout: 15_000 })
  if (shots) {
    for (let frame = 0; frame < 6; frame++) {
      await page.clock.runFor(frame === 0 ? 60 : 150)
      await page.screenshot({
        path: `${shots}/vortex-${frame}.png`,
        clip: { x: 840, y: 150, width: 440, height: 220 },
      })
    }
  }
})
