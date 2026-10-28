import { describe, expect, test } from "vitest"
import { formatBusiness, formatDuration } from "./format.ts"
import { mentionAt, parseMentions } from "./mentions.ts"
import { parseTags, tagAt } from "./tags.ts"
import { nextVersionName } from "./version-name.ts"

describe("R6 menções", () => {
  const handles = ["ana", "bob.silva"]
  test("menção conhecida atribui e sai do título, sem diferenciar maiúsculas (CA5)", () => {
    expect(parseMentions("Ajustar CSS @ANA @fulano", handles)).toEqual({
      title: "Ajustar CSS @fulano",
      assignee: "ana",
    })
  })
  test("vale a última menção conhecida e todas saem do título", () => {
    expect(parseMentions("@ana revisar @bob.silva hoje", handles)).toEqual({
      title: "revisar hoje",
      assignee: "bob.silva",
    })
  })
  test("menção só vale no início ou depois de espaço", () => {
    expect(parseMentions("email ana@ana.com", handles)).toEqual({
      title: "email ana@ana.com",
      assignee: null,
    })
  })
  test("pontuação final não faz parte do handle", () => {
    expect(parseMentions("Falar com @ana.", handles)).toEqual({ title: "Falar com .", assignee: "ana" })
  })
  test("título só com menção fica vazio (R1 valida depois)", () => {
    expect(parseMentions("  @ana  ", handles)).toEqual({ title: "", assignee: "ana" })
  })
  test("R7 detecta a menção sendo digitada antes do cursor", () => {
    expect(mentionAt("Corrigir @an", 12)).toEqual({ query: "an", start: 9 })
    expect(mentionAt("Corrigir @", 10)).toEqual({ query: "", start: 9 })
    expect(mentionAt("a@b", 3)).toBeNull()
  })
})

test("R20 nome da próxima versão", () => {
  expect(nextVersionName("v1")).toBe("v2")
  expect(nextVersionName("v1.3")).toBe("v1.4")
  expect(nextVersionName("v1.9")).toBe("v1.10")
  expect(nextVersionName("2026.09")).toBe("2026.10")
  expect(nextVersionName("v2-beta")).toBe("v3-beta")
  expect(nextVersionName("Alfa")).toBe("Alfa.1")
})

test("R25 R30 formatação de duração", () => {
  expect(formatDuration(null)).toBe("—")
  expect(formatDuration(20_000)).toBe("<1min")
  expect(formatDuration(45 * 60_000)).toBe("45min")
  expect(formatDuration(3 * 3_600_000 + 20 * 60_000)).toBe("3h 20min")
  expect(formatDuration(3 * 3_600_000)).toBe("3h")
  expect(formatDuration(60 * 3_600_000)).toBe("2d 12h")
  expect(formatDuration(48 * 3_600_000 + 10 * 60_000)).toBe("2d")
  // Business hours never turn into days.
  expect(formatBusiness(19.5 * 3_600_000)).toBe("19h 30min")
  expect(formatBusiness(null)).toBe("—")
})

describe("R40 tags", () => {
  test("#tag sai do título, minúscula e sem repetição", () => {
    expect(parseTags("Corrigir login #Bug #auth #bug")).toEqual({
      title: "Corrigir login",
      tags: ["bug", "auth"],
    })
  })
  test("#12 e e-mail não são tags", () => {
    expect(parseTags("Ver #12 e a#b")).toEqual({ title: "Ver #12 e a#b", tags: [] })
  })
  test("tag sendo digitada antes do cursor", () => {
    expect(tagAt("Corrigir #bu", 12)).toEqual({ query: "bu", start: 9 })
    expect(tagAt("Corrigir #", 10)).toEqual({ query: "", start: 9 })
    expect(tagAt("Ver #1", 6)).toBeNull()
  })
})
