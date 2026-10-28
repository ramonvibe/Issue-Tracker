import { expect, test } from "vitest"
import { businessMs } from "./business-hours.ts"

const H = 3_600_000
const sp = (iso: string) => Date.parse(`${iso}-03:00`) // São Paulo local time

test("R24 conta só seg–sex, 8h30–18h, no fuso de São Paulo", () => {
  // Wednesday 2026-10-28.
  expect(businessMs(sp("2026-10-28T09:00"), sp("2026-10-28T11:00"))).toBe(2 * H)
  expect(businessMs(sp("2026-10-28T07:00"), sp("2026-10-28T09:00"))).toBe(0.5 * H)
  expect(businessMs(sp("2026-10-28T17:00"), sp("2026-10-28T23:00"))).toBe(1 * H)
  // Overnight: 17:00 → next day 10:00 = 1h + 1h30.
  expect(businessMs(sp("2026-10-28T17:00"), sp("2026-10-29T10:00"))).toBe(2.5 * H)
  // A full business day is 9h30.
  expect(businessMs(sp("2026-10-28T00:00"), sp("2026-10-29T00:00"))).toBe(9.5 * H)
})

test("R24 fim de semana não conta", () => {
  // Friday 17:00 → Monday 09:30 (2026-10-30 is a Friday).
  expect(businessMs(sp("2026-10-30T17:00"), sp("2026-11-02T09:30"))).toBe(2 * H)
  expect(businessMs(sp("2026-10-31T10:00"), sp("2026-11-01T15:00"))).toBe(0)
  // Two full weeks = 10 business days.
  expect(businessMs(sp("2026-10-26T00:00"), sp("2026-11-09T00:00"))).toBe(95 * H)
})

test("R24 intervalo vazio ou invertido dá zero", () => {
  expect(businessMs(sp("2026-10-28T10:00"), sp("2026-10-28T10:00"))).toBe(0)
  expect(businessMs(sp("2026-10-28T11:00"), sp("2026-10-28T10:00"))).toBe(0)
})
