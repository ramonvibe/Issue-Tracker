import { useQuery } from "@tanstack/react-query"
import { type FormEvent, useEffect, useRef, useState } from "react"
import { api, unwrap } from "./api.ts"
import type { Board } from "./board-cache.ts"
import type { View } from "./search.ts"
import { Button, ErrorText, inputClass, Popover } from "./ui.tsx"

type Version = Board["versions"][number]

const chevron = (
  <svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor">
    <path d="M2 4l3 3 3-3" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

// R18: the selector lists the current version, the closed ones (newest first) and "Todas".
// R20a: only the current version offers "Renomear".
export function VersionSelect(props: {
  versions: Version[]
  selected: View
  onSelect: (view: View) => void
  onRename: (id: number, name: string) => Promise<unknown>
}) {
  const label =
    props.selected === "all" ? "Todas" : (props.versions.find((v) => v.id === props.selected)?.name ?? "…")
  return (
    <Popover
      label="Versão do Concluído"
      trigger={(p) => (
        <button
          type="button"
          {...p}
          aria-label={`Versão exibida: ${label}`}
          className="flex h-7 items-center gap-1.5 rounded-md bg-surface px-2 font-mono text-[0.7rem] font-normal text-muted hover:text-text"
        >
          {label}
          {chevron}
        </button>
      )}
    >
      {(close) => <VersionList {...props} close={close} />}
    </Popover>
  )
}

// A component of its own so the rename/error state resets every time the popover opens.
function VersionList(props: Parameters<typeof VersionSelect>[0] & { close: () => void }) {
  const { close } = props
  const [renaming, setRenaming] = useState(false)
  const [error, setError] = useState<Error | null>(null)
  const row = "flex h-8 flex-1 items-center rounded-lg px-2.5 text-left text-sm hover:bg-surface-2"
  return (
    <ul className="grid min-w-44 gap-0.5">
      {props.versions.map((v) => (
        <li key={v.id} className="flex items-center gap-1">
          {v.current && renaming ? (
            <form
              className="flex-1"
              onSubmit={(e) => {
                e.preventDefault()
                const name = new FormData(e.currentTarget).get("name") as string
                if (name.trim() === v.name) return close()
                setError(null)
                props.onRename(v.id, name).then(close, (err: Error) => setError(err))
              }}
            >
              <input
                name="name"
                aria-label="Novo nome da versão"
                defaultValue={v.name}
                maxLength={30}
                required
                autoFocus
                autoComplete="off"
                onFocus={(e) => e.target.select()}
                className={inputClass}
              />
            </form>
          ) : (
            <>
              <button
                type="button"
                aria-pressed={props.selected === v.id}
                onClick={() => {
                  props.onSelect(v.id)
                  close()
                }}
                className={`${row} ${props.selected === v.id ? "font-medium text-text" : "text-muted"}`}
              >
                {v.name}
                {v.current ? " (atual)" : ""}
              </button>
              {v.current && (
                <button
                  type="button"
                  aria-label={`Renomear ${v.name}`}
                  onClick={() => setRenaming(true)}
                  className="h-8 rounded-lg px-2 text-xs text-muted hover:bg-surface-2 hover:text-text"
                >
                  Renomear
                </button>
              )}
            </>
          )}
        </li>
      ))}
      <li className="flex">
        <button
          type="button"
          aria-pressed={props.selected === "all"}
          onClick={() => {
            props.onSelect("all")
            close()
          }}
          className={`${row} ${props.selected === "all" ? "font-medium text-text" : "text-muted"}`}
        >
          Todas
        </button>
      </li>
      {error && (
        <li className="px-1">
          <ErrorText error={error} />
        </li>
      )}
    </ul>
  )
}

// R19–R21: the suggested name is pre-filled and selected; Enter closes the version.
export function CloseVersion(props: {
  projectId: number
  currentName: string
  // False only when the board already shows that the current version has no done task (R21).
  enabled: boolean
  onClose: (name: string) => Promise<unknown>
}) {
  return (
    <span title={props.enabled ? undefined : "Conclua ao menos uma task"} className="inline-flex">
      <Popover
        label="Fechar versão"
        align="right"
        trigger={(p) => (
          <Button
            variant="ghost"
            {...p}
            disabled={!props.enabled}
            className="h-7 px-2 text-xs font-normal text-muted"
          >
            Fechar versão
          </Button>
        )}
      >
        {(close) => <CloseForm {...props} done={close} />}
      </Popover>
    </span>
  )
}

function CloseForm(props: Parameters<typeof CloseVersion>[0] & { done: () => void }) {
  const next = useQuery({
    queryKey: ["next-name", props.projectId],
    queryFn: () =>
      unwrap(api.projects[":id"].versions["next-name"].$get({ param: { id: String(props.projectId) } })),
    gcTime: 0,
    staleTime: 0,
  })
  const [error, setError] = useState<Error | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const ready = next.data !== undefined
  useEffect(() => {
    if (!ready) return
    input.current?.focus()
    input.current?.select()
  }, [ready])
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setError(null)
    props
      .onClose(new FormData(e.currentTarget).get("name") as string)
      .then(props.done, (err: Error) => setError(err))
  }
  return (
    <form className="grid w-72 gap-3 p-1.5" onSubmit={submit}>
      <label className="grid gap-1.5 text-sm">
        <span className="text-xs font-medium text-muted">
          Nome da próxima versão (fecha {props.currentName})
        </span>
        {ready ? (
          <input
            ref={input}
            name="name"
            aria-label="Nome da próxima versão"
            defaultValue={next.data.name}
            maxLength={30}
            required
            autoComplete="off"
            className={inputClass}
          />
        ) : (
          <span className="h-9 text-sm text-muted">…</span>
        )}
      </label>
      <ErrorText error={error ?? next.error} />
      <Button type="submit" disabled={!ready}>
        Fechar {props.currentName}
      </Button>
    </form>
  )
}
