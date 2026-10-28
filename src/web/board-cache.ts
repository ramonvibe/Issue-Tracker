import type { InferResponseType } from "hono/client"
import type { api } from "./api.ts"
import type { Status } from "./tasks.ts"

type Response = InferResponseType<(typeof api.projects)[":id"]["board"]["$get"], 200>
// `pending` marks a card created optimistically that the server has not confirmed yet.
export type Card = Response["columns"][Status][number] & { pending?: boolean }
export type Board = Omit<Response, "columns"> & { columns: Record<Status, Card[]> }
export type Placement = { after?: number; before?: number }

// Pure, optimistic version of the server's move: same neighbour semantics as POST /move
// (no neighbour means the top of the column).
export function moveCard(board: Board, number: number, status: Status, at: Placement = {}) {
  let moving: Card | undefined
  const columns = Object.fromEntries(
    Object.entries(board.columns).map(([s, cards]) => [
      s,
      cards.filter((c) => {
        if (c.number !== number) return true
        moving = c
        return false
      }),
    ]),
  ) as Board["columns"]
  if (moving) {
    // R15 R16: entering done stamps the current version; leaving it clears the stamp (the ghost comes with the refetch).
    const was = Object.entries(board.columns).find(([, cards]) => cards.some((c) => c.number === number))?.[0]
    if (was !== status) {
      const stamped = status === "done"
      moving = {
        ...moving,
        versionId: stamped ? board.version.id : null,
        versionName: stamped ? board.version.name : null,
      }
    }
    const target = columns[status]
    const anchor = target.findIndex((c) => c.number === (at.after ?? at.before))
    const index = anchor < 0 ? 0 : at.after ? anchor + 1 : anchor
    target.splice(index, 0, moving)
  }
  return { ...board, columns }
}

export const addCard = (board: Board, card: Card): Board => ({
  ...board,
  columns: { ...board.columns, todo: [card, ...board.columns.todo] },
})

export type CardFields = Partial<Pick<Card, "title" | "assigneeId" | "priority" | "dueDate" | "tags">>

export const patchCard = (board: Board, number: number, fields: CardFields): Board => ({
  ...board,
  columns: Object.fromEntries(
    Object.entries(board.columns).map(([s, cards]) => [
      s,
      cards.map((c) => (c.number === number ? { ...c, ...fields } : c)),
    ]),
  ) as Board["columns"],
})

// Burying takes the card off the board and into the graveyard counter (R36).
export const removeCard = (board: Board, number: number): Board => {
  const columns = Object.fromEntries(
    Object.entries(board.columns).map(([s, cards]) => [s, cards.filter((c) => c.number !== number)]),
  ) as Board["columns"]
  return { ...board, columns, archivedCount: board.archivedCount + 1 }
}
