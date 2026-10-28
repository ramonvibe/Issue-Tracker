import { useMutation, useQueryClient } from "@tanstack/react-query"
import { api, unwrap } from "./api.ts"
import { addCard, type Board, moveCard, type Placement } from "./board-cache.ts"

export const COLUMNS = [
  { status: "todo", title: "A fazer" },
  { status: "doing", title: "Fazendo" },
  { status: "done", title: "Concluído" },
] as const

export type Status = (typeof COLUMNS)[number]["status"]
export const STATUS_LABEL = Object.fromEntries(COLUMNS.map((c) => [c.status, c.title])) as Record<
  Status,
  string
>

let tempNumber = 0

// Every mutation applies its effect to the cache first (well under 100 ms), rolls back if the server
// refuses, and refetches afterwards so the cache converges on the server's truth (R32).
export function useTaskMutations(projectId: number) {
  const queryClient = useQueryClient()
  const boardKey = ["board", projectId]
  const param = { id: String(projectId) }

  const optimistic = async (apply: (b: Board) => Board) => {
    await queryClient.cancelQueries({ queryKey: boardKey })
    const snapshot = queryClient.getQueryData<Board>(boardKey)
    if (snapshot) queryClient.setQueryData(boardKey, apply(snapshot))
    return snapshot
  }
  const rollback = (snapshot: Board | undefined) => {
    if (snapshot) queryClient.setQueryData(boardKey, snapshot)
  }
  // Refetch only after the last in-flight mutation: an earlier response would erase later optimistic cards.
  const refresh = () => {
    // Prefix match: creates and moves of this board count together.
    if (queryClient.isMutating({ mutationKey: boardKey }) <= 1) {
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: boardKey }),
        queryClient.invalidateQueries({ queryKey: ["task", projectId] }),
      ])
    }
  }

  return {
    create: useMutation({
      mutationKey: [...boardKey, "create"],
      mutationFn: (title: string) => unwrap(api.projects[":id"].tasks.$post({ param, json: { title } })),
      onMutate: (title) =>
        optimistic((b) =>
          addCard(b, { number: --tempNumber, title: title.trim(), position: "", pending: true }),
        ),
      onError: (_e, _v, snapshot) => rollback(snapshot),
      onSettled: () => refresh(),
    }),
    move: useMutation({
      mutationKey: [...boardKey, "move"],
      mutationFn: ({ number, ...json }: { number: number; status: Status } & Placement) =>
        unwrap(api.projects[":id"].tasks[":n"].move.$post({ param: { ...param, n: String(number) }, json })),
      onMutate: ({ number, status, after, before }) =>
        optimistic((b) => moveCard(b, number, status, { after, before })),
      onError: (_e, _v, snapshot) => rollback(snapshot),
      onSettled: () => refresh(),
    }),
  }
}
