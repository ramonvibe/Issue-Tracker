import { describe, expect, test } from "vitest"
import { addCard, type Board, moveCard, patchCard, removeCard } from "./board-cache.ts"

const card = (number: number) => ({
  number,
  title: `T${number}`,
  position: "",
  assigneeId: null,
  priority: null,
  dueDate: null,
  tags: [],
  versionId: null,
  versionName: null,
  pastVersions: [],
})
const board = (): Board =>
  ({
    project: {},
    version: { id: 1, name: "v1" },
    columns: { todo: [card(1)], doing: [card(2), card(3)], done: [] },
    archivedCount: 0,
  }) as unknown as Board
const numbers = (b: Board) =>
  Object.fromEntries(Object.entries(b.columns).map(([k, v]) => [k, v.map((c) => c.number)]))

describe("moveCard", () => {
  test("R15 R16 entering done stamps the current version, leaving it clears the stamp", () => {
    const into = moveCard(board(), 1, "done")
    expect(into.columns.done[0]).toMatchObject({ versionId: 1, versionName: "v1" })
    const out = moveCard(into, 1, "doing")
    expect(out.columns.doing[0]).toMatchObject({ versionId: null, versionName: null })
    // Reordering inside done keeps the version it already had.
    const kept = moveCard({ ...into, version: { id: 2, name: "v2" } }, 1, "done")
    expect(kept.columns.done[0]).toMatchObject({ versionId: 1, versionName: "v1" })
  })

  test("goes to the top of the target column by default and leaves the input untouched", () => {
    const before = board()
    const after = moveCard(before, 1, "doing")
    expect(numbers(after)).toMatchObject({ todo: [], doing: [1, 2, 3] })
    expect(numbers(before)).toMatchObject({ todo: [1], doing: [2, 3] })
  })

  test("honours after/before neighbours, including reordering inside a column", () => {
    expect(numbers(moveCard(board(), 1, "doing", { before: 3 })).doing).toEqual([2, 1, 3])
    expect(numbers(moveCard(board(), 1, "doing", { after: 3 })).doing).toEqual([2, 3, 1])
    expect(numbers(moveCard(board(), 3, "doing", { before: 2 })).doing).toEqual([3, 2])
  })

  test("addCard puts the new card on top of todo", () => {
    expect(numbers(addCard(board(), card(9))).todo).toEqual([9, 1])
  })
})

describe("patchCard and removeCard", () => {
  test("R5 patchCard changes only the named card and leaves the input untouched", () => {
    const before = board()
    const after = patchCard(before, 2, { assigneeId: 7 })
    expect(after.columns.doing.map((c) => c.assigneeId)).toEqual([7, null])
    expect(before.columns.doing[0]?.assigneeId).toBeNull()
  })

  test("R36 removeCard takes the card off the board and counts it in the graveyard", () => {
    const after = removeCard(board(), 3)
    expect(numbers(after).doing).toEqual([2])
    expect(after.archivedCount).toBe(1)
  })
})
