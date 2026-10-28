import { type RefObject, useLayoutEffect, useRef, useState } from "react"
import { mentionAt } from "../shared/mentions.ts"
import { Avatar, type User } from "./people.tsx"
import { inputClass } from "./ui.tsx"

// R1 R4 R7: the quick-create field with the @mention autocomplete.
// Tab completes; Enter completes too, unless what is typed already is the whole handle (then it submits,
// so `Corrigir login @ana` + Enter stays one interaction, CA1). Esc closes the list before anything else.
export function QuickCreate({
  inputRef,
  users,
  onCreate,
  onEscapeEmpty,
}: {
  inputRef: RefObject<HTMLInputElement | null>
  users: User[]
  onCreate: (title: string) => void
  onEscapeEmpty: () => void
}) {
  const [value, setValue] = useState("")
  const [caret, setCaret] = useState(0)
  const [picked, setPicked] = useState<number | null>(null) // set once the arrows were used
  const [dismissed, setDismissed] = useState(false)
  const nextCaret = useRef<number | null>(null)

  const mention = dismissed ? null : mentionAt(value, caret)
  const options = mention
    ? users
        .filter(
          (u) =>
            u.handle.toLowerCase().startsWith(mention.query) ||
            u.name.toLowerCase().startsWith(mention.query),
        )
        .slice(0, 6)
    : []
  const open = mention !== null && options.length > 0
  const exact = options.findIndex((u) => u.handle.toLowerCase() === mention?.query)
  const active = Math.min(picked ?? Math.max(exact, 0), options.length - 1)

  useLayoutEffect(() => {
    if (nextCaret.current === null) return
    inputRef.current?.setSelectionRange(nextCaret.current, nextCaret.current)
    setCaret(nextCaret.current)
    nextCaret.current = null
  })

  const complete = (user: User) => {
    if (!mention) return
    const head = `${value.slice(0, mention.start)}@${user.handle} `
    setValue(head + value.slice(caret))
    nextCaret.current = head.length
    setPicked(null)
  }

  return (
    <form
      className="relative"
      onSubmit={(e) => {
        e.preventDefault()
        const title = value.trim()
        if (!title) return
        setValue("")
        setCaret(0)
        onCreate(title)
      }}
    >
      <input
        ref={inputRef}
        name="title"
        aria-label="Nova task"
        placeholder="Nova task… @pessoa para atribuir"
        maxLength={240}
        autoComplete="off"
        autoFocus
        role="combobox"
        aria-expanded={open}
        aria-controls="mention-list"
        aria-autocomplete="list"
        aria-activedescendant={open ? `mention-${options[active]?.id}` : undefined}
        value={value}
        className={`${inputClass} h-12 rounded-2xl px-4 text-base shadow-card`}
        onChange={(e) => {
          setValue(e.target.value)
          setCaret(e.target.selectionStart ?? e.target.value.length)
          setPicked(null)
          setDismissed(false)
        }}
        onSelect={(e) => setCaret(e.currentTarget.selectionStart ?? 0)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          const selected = options[active]
          if (open && selected && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault()
            setPicked((active + (e.key === "ArrowDown" ? 1 : -1) + options.length) % options.length)
          } else if (open && selected && e.key === "Tab") {
            e.preventDefault()
            complete(selected)
          } else if (
            open &&
            selected &&
            e.key === "Enter" &&
            (picked !== null || selected.handle.toLowerCase() !== mention?.query)
          ) {
            e.preventDefault()
            complete(selected)
          } else if (e.key === "Escape") {
            e.preventDefault()
            if (open) setDismissed(true)
            else if (value) {
              setValue("")
              setCaret(0)
            } else onEscapeEmpty() // R4
          }
        }}
      />
      {open && (
        <ul
          id="mention-list"
          role="listbox"
          aria-label="Pessoas"
          className="absolute inset-x-0 top-full z-20 mt-1.5 grid gap-0.5 rounded-xl border border-border bg-surface p-1.5 shadow-float"
        >
          {options.map((u, i) => (
            <li
              key={u.id}
              id={`mention-${u.id}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault() // keep focus in the input
                complete(u)
              }}
              className={`flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm ${i === active ? "bg-surface-2" : ""}`}
            >
              <Avatar user={u} size={22} />
              <span className="min-w-0 flex-1 truncate">{u.name}</span>
              <span className="font-mono text-[0.7rem] text-muted">@{u.handle}</span>
            </li>
          ))}
        </ul>
      )}
    </form>
  )
}
