import { describe, expect, test } from "vitest"
import { boardSearch } from "./search.ts"

describe("boardSearch", () => {
  test("R41 keeps a valid tag next to the version filter and drops anything else", () => {
    expect(boardSearch({ v: 3, tag: "bug" })).toEqual({ v: 3, tag: "bug" })
    expect(boardSearch({ tag: "api_v2" })).toEqual({ tag: "api_v2" })
    // The router JSON-parses values, so a tag named "true" arrives as a boolean.
    expect(boardSearch({ tag: true })).toEqual({ tag: "true" })
    for (const tag of ["Bug", "1x", "com espaço", "", "x".repeat(31), 12, null, ["bug"]]) {
      expect(boardSearch({ tag }), JSON.stringify(tag)).toEqual({})
    }
    expect(boardSearch({})).toEqual({})
  })
})
