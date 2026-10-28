import { type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from "react"
import { mentionAt } from "../shared/mentions.ts"
import { tagAt } from "../shared/tags.ts"
import { Avatar, type User } from "./people.tsx"
import { controlBase } from "./ui.tsx"

type Option = { key: string; insert: string; exact: boolean; node: ReactNode }

// R1 R4 R7 R40: the quick-create field with the @mention and #tag autocompletes.
// Tab completes; Enter completes too, unless what is typed already is the whole handle (then it submits,
// so `Corrigir login @ana` + Enter stays one interaction, CA1). Esc closes the list before anything else.
export function QuickCreate({
  inputRef,
  users,
  tags,
  onCreate,
  onEscapeEmpty,
  trailing,
}: {
  inputRef: RefObject<HTMLInputElement | null>
  users: User[]
  tags: string[]
  onCreate: (title: string) => void
  onEscapeEmpty: () => void
  // Sits inside the field, on its right (the active tag filter pill).
  trailing?: ReactNode
}) {
  const [value, setValue] = useState("")
  const [caret, setCaret] = useState(0)
  const [picked, setPicked] = useState<number | null>(null) // set once the arrows were used
  const [dismissed, setDismissed] = useState(false)
  const nextCaret = useRef<number | null>(null)

  const mention = dismissed ? null : mentionAt(value, caret)
  const tag = dismissed ? null : tagAt(value, caret)
  const trigger = mention ?? tag
  const options: Option[] = mention
    ? users
        .filter(
          (u) =>
            u.handle.toLowerCase().startsWith(mention.query) ||
            u.name.toLowerCase().startsWith(mention.query),
        )
        .slice(0, 6)
        .map((u) => ({
          key: `mention-${u.id}`,
          insert: `@${u.handle}`,
          exact: u.handle.toLowerCase() === mention.query,
          node: (
            <>
              <Avatar user={u} size={22} />
              <span className="min-w-0 flex-1 truncate">{u.name}</span>
              <span className="font-mono text-[0.7rem] text-muted">@{u.handle}</span>
            </>
          ),
        }))
    : tag
      ? tags
          .filter((t) => t.startsWith(tag.query))
          .slice(0, 6)
          .map((t) => ({
            key: `tag-${t}`,
            insert: `#${t}`,
            exact: t === tag.query,
            node: <span className="font-mono text-[0.8rem]">#{t}</span>,
          }))
      : []
  const open = trigger !== null && options.length > 0
  const exact = options.findIndex((o) => o.exact)
  const active = Math.min(picked ?? Math.max(exact, 0), options.length - 1)

  useLayoutEffect(() => {
    if (nextCaret.current === null) return
    inputRef.current?.setSelectionRange(nextCaret.current, nextCaret.current)
    setCaret(nextCaret.current)
    nextCaret.current = null
  })

  const complete = (option: Option) => {
    if (!trigger) return
    const head = `${value.slice(0, trigger.start)}${option.insert} `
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
        aria-activedescendant={open ? options[active]?.key : undefined}
        value={value}
        className={`${controlBase} glass-strong h-12 rounded-2xl px-4 text-base ${trailing ? "pr-36" : ""}`}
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
          } else if (open && selected && e.key === "Enter" && (picked !== null || !selected.exact)) {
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
      {trailing && <div className="absolute inset-y-0 right-2.5 flex items-center">{trailing}</div>}
      {open && (
        <ul
          id="mention-list"
          role="listbox"
          aria-label={mention ? "Pessoas" : "Tags"}
          className="glass absolute inset-x-0 top-full z-20 mt-1.5 grid gap-0.5 rounded-xl p-1.5"
        >
          {options.map((o, i) => (
            <li
              key={o.key}
              id={o.key}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault() // keep focus in the input
                complete(o)
              }}
              className={`flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm ${i === active ? "bg-surface-2" : ""}`}
            >
              {o.node}
            </li>
          ))}
        </ul>
      )}
    </form>
  )
}
