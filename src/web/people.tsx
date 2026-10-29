import { useQuery } from "@tanstack/react-query"
import { useEffect, useRef } from "react"
import { api, unwrap } from "./api.ts"
import { Popover } from "./ui.tsx"

export type User = { id: number; name: string; handle: string; avatar: number | null }

export const useUsers = () =>
  useQuery({ queryKey: ["users"], queryFn: () => unwrap(api.users.$get()), staleTime: 60_000 })
export const useMe = () => useQuery({ queryKey: ["me"], queryFn: () => unwrap(api.me.$get()) })

const initials = (name: string) => {
  const words = name.trim().split(/\s+/)
  return ((words[0]?.[0] ?? "?") + (words.length > 1 ? (words.at(-1)?.[0] ?? "") : "")).toUpperCase()
}

// R47: the user's photo when there is one; otherwise (or if it fails to load) initials on a deterministic
// colour. White text on 28% lightness stays above 4.5:1 for every hue.
export function Avatar({
  user,
  size = 24,
}: {
  user: { id: number; name: string; avatar?: number | null } | undefined
  size?: number
}) {
  return (
    <span
      aria-hidden="true"
      className="relative grid shrink-0 place-items-center overflow-hidden rounded-full font-semibold text-white"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.4,
        background: `hsl(${((user?.id ?? 0) * 137.5) % 360} 50% 28%)`,
      }}
    >
      {user ? initials(user.name) : "?"}
      {user?.avatar ? (
        <img
          key={user.avatar}
          src={`/api/users/${user.id}/avatar?v=${user.avatar}`}
          alt=""
          loading="lazy"
          decoding="async"
          className="absolute inset-0 size-full object-cover"
          onError={(e) => {
            e.currentTarget.hidden = true
          }}
        />
      ) : null}
    </span>
  )
}

// The dashed circle of a task nobody owns (R8).
export function EmptyAvatar({ size = 24 }: { size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="grid shrink-0 place-items-center rounded-full border border-dashed border-muted/70 text-muted"
      style={{ width: size, height: size }}
    >
      <svg
        width={size * 0.55}
        height={size * 0.55}
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
      >
        <circle cx="8" cy="5.5" r="2.5" />
        <path d="M3 13.5c.5-2.5 2.5-3.5 5-3.5s4.5 1 5 3.5" strokeLinecap="round" />
      </svg>
    </span>
  )
}

// R8: the list of people, "Ninguém" last. Arrow keys move through it, Enter/click picks.
export function PeopleMenu({
  users,
  value,
  onPick,
}: {
  users: User[]
  value: number | null
  onPick: (id: number | null) => void
}) {
  const menu = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const items = menu.current?.querySelectorAll<HTMLElement>("button")
    ;(menu.current?.querySelector<HTMLElement>("[aria-checked=true]") ?? items?.[0])?.focus()
  }, [])
  const item =
    "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-surface-2 focus-visible:bg-surface-2"
  return (
    <div
      ref={menu}
      role="menu"
      aria-label="Responsável"
      className="grid"
      onKeyDown={(e) => {
        const items = [...(menu.current?.querySelectorAll<HTMLElement>("button") ?? [])]
        const i = items.indexOf(document.activeElement as HTMLElement)
        const next = { ArrowDown: i + 1, ArrowUp: i - 1 }[e.key]
        if (next === undefined) return
        e.preventDefault()
        items[(next + items.length) % items.length]?.focus()
      }}
    >
      {users.map((u) => (
        <button
          key={u.id}
          type="button"
          role="menuitemradio"
          aria-checked={u.id === value}
          className={item}
          onClick={() => onPick(u.id)}
        >
          <Avatar user={u} size={22} />
          <span className="min-w-0 flex-1 truncate">{u.name}</span>
          <span className="font-mono text-[0.7rem] text-muted">@{u.handle}</span>
        </button>
      ))}
      <button
        type="button"
        role="menuitemradio"
        aria-checked={value === null}
        className={`${item} mt-1 border-t border-border text-muted`}
        onClick={() => onPick(null)}
      >
        Ninguém
      </button>
    </div>
  )
}

export function AssigneePicker({
  users,
  value,
  onPick,
  trigger,
  className,
}: {
  users: User[]
  value: number | null
  onPick: (id: number | null) => void
  trigger: Parameters<typeof Popover>[0]["trigger"]
  className?: string
}) {
  return (
    <Popover label="Responsável" align="right" trigger={trigger} className={className}>
      {(close) => (
        <PeopleMenu
          users={users}
          value={value}
          onPick={(id) => {
            close()
            onPick(id)
          }}
        />
      )}
    </Popover>
  )
}
