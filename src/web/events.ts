import { useQueryClient } from "@tanstack/react-query"
import { useCallback, useEffect, useRef } from "react"
import { clientId } from "./api.ts"

// Events that arrived during a local drag are held until it ends.
type Pending = { all: boolean; numbers: Set<number> }

// R31 R33: keeps every query of the project (board, open task, graveyard, metrics) in sync with other tabs.
// Query keys are `[name, projectId, ...]`; task queries are `["task", projectId, number]`.
export function useProjectEvents(projectId: number, busy = false) {
  const queryClient = useQueryClient()
  const pending = useRef<Pending | null>(null)
  const busyRef = useRef(busy)

  const flush = useCallback(() => {
    const todo = pending.current
    if (!todo || busyRef.current) return
    // A local mutation refetches when it settles, and that refetch also covers whatever arrived meanwhile.
    const mutating = queryClient.isMutating({ predicate: (m) => m.options.mutationKey?.[1] === projectId })
    pending.current = null
    if (mutating > 0) return
    void queryClient.invalidateQueries({
      predicate: ({ queryKey: [name, id, number] }) =>
        id === projectId && (name !== "task" || todo.all || todo.numbers.has(number as number)),
    })
  }, [queryClient, projectId])

  useEffect(() => {
    busyRef.current = busy
    if (!busy) flush()
  }, [busy, flush])

  useEffect(() => {
    const note = (number: number | undefined) => {
      const todo = (pending.current ??= { all: false, numbers: new Set() })
      if (number === undefined) todo.all = true
      else todo.numbers.add(number)
      flush()
    }
    const source = new EventSource(`/api/projects/${projectId}/events?clientId=${clientId}`)
    let dropped = false
    source.addEventListener("change", (e) => note((JSON.parse(e.data) as { number?: number }).number))
    source.addEventListener("error", () => {
      dropped = true
    })
    // R33: after a reconnect we may have missed events, so fetch everything again.
    source.addEventListener("open", () => {
      if (dropped) note(undefined)
      dropped = false
    })
    return () => source.close()
  }, [projectId, flush])
}
