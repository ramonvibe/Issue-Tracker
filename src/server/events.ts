// R31: in-process pub/sub, one channel per project.
// shortcut: single process bus; move to Postgres LISTEN/NOTIFY if we run more than one instance.
export type ProjectEvent = { kind: string; number?: number; clientId?: string }
type Listener = (event: ProjectEvent) => void

const channels = new Map<number, Set<Listener>>()

export function subscribe(projectId: number, listener: Listener) {
  const set = channels.get(projectId) ?? new Set<Listener>()
  channels.set(projectId, set.add(listener))
  return () => {
    set.delete(listener)
    if (set.size === 0 && channels.get(projectId) === set) channels.delete(projectId)
  }
}

// Call after the transaction committed, so a subscriber that refetches always sees the change.
export function publish(projectId: number, event: ProjectEvent) {
  for (const listener of channels.get(projectId) ?? []) {
    try {
      listener(event)
    } catch (error) {
      console.error(error)
    }
  }
}

export const listenerCount = (projectId: number) => channels.get(projectId)?.size ?? 0
