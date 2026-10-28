import { useMutation } from "@tanstack/react-query"
import { useEffect, useState } from "react"
import { api, unwrap } from "./api.ts"
import { useMe } from "./people.tsx"
import { Button, ErrorText, inputClass, Popover, Toast, type ToastMessage } from "./ui.tsx"

// R34: admin-only. One click creates the link and copies it; if the browser refuses the clipboard,
// the link is shown in a popover to copy by hand.
export function InviteButton() {
  const me = useMe().data
  const [toast, setToast] = useState<ToastMessage | null>(null)
  const [link, setLink] = useState<string | null>(null)
  const invite = useMutation({
    mutationFn: async () => {
      const { token } = await unwrap(api.invites.$post())
      return `${location.origin}/convite/${token}`
    },
    onSuccess: async (url) => {
      try {
        await navigator.clipboard.writeText(url)
        setToast({ text: "Link de convite copiado", tone: "ok" })
      } catch {
        setLink(url)
      }
    },
    onError: (e) => setToast({ text: e.message, tone: "error" }),
  })
  if (me?.role !== "admin") return null
  return (
    <>
      <Button
        variant="ghost"
        className="h-8 px-2.5"
        disabled={invite.isPending}
        onClick={() => invite.mutate()}
      >
        Convidar
      </Button>
      {link && (
        <div className="fixed inset-x-0 bottom-5 z-40 flex justify-center px-4">
          <div
            role="dialog"
            aria-label="Link de convite"
            className="flex w-full max-w-lg animate-pop items-center gap-2 rounded-xl border border-border bg-surface p-3 shadow-float"
          >
            <input
              readOnly
              aria-label="Link de convite"
              value={link}
              onFocus={(e) => e.target.select()}
              className={inputClass}
            />
            <Button
              onClick={() => {
                navigator.clipboard?.writeText(link).catch(() => {})
                setLink(null)
              }}
            >
              Copiar
            </Button>
            <Button variant="ghost" onClick={() => setLink(null)} aria-label="Fechar">
              ×
            </Button>
          </div>
        </div>
      )}
      <Toast message={toast} onDismiss={() => setToast(null)} />
    </>
  )
}

// R39: rename (name + Enter) and the ghosts flag, shown inverted ("Remover fantasmas das métricas").
export function ProjectSettings({
  name,
  ghostsInMetrics,
  onSave,
}: {
  name: string
  ghostsInMetrics: boolean
  onSave: (patch: { name?: string; ghostsInMetrics?: boolean }) => Promise<unknown>
}) {
  const [error, setError] = useState<Error | null>(null)
  // The checkbox flips at once (a local copy); the board query catches up right after.
  const [removed, setRemoved] = useState(!ghostsInMetrics)
  useEffect(() => setRemoved(!ghostsInMetrics), [ghostsInMetrics])
  const save = (patch: { name?: string; ghostsInMetrics?: boolean }, after?: () => void) => {
    setError(null)
    onSave(patch).then(after, (e: Error) => {
      setError(e)
      setRemoved(!ghostsInMetrics)
    })
  }
  return (
    <Popover
      label="Configurações do projeto"
      align="right"
      trigger={(p) => (
        <Button variant="ghost" className="size-8 px-0" aria-label="Configurações do projeto" {...p}>
          <svg
            aria-hidden="true"
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
          >
            <circle cx="8" cy="8" r="2.2" />
            <path
              d="M8 1.5v1.7M8 12.8v1.7M1.5 8h1.7M12.8 8h1.7M3.4 3.4l1.2 1.2M11.4 11.4l1.2 1.2M12.6 3.4l-1.2 1.2M4.6 11.4l-1.2 1.2"
              strokeLinecap="round"
            />
          </svg>
        </Button>
      )}
    >
      {(close) => (
        <form
          className="grid w-72 gap-3 p-1.5"
          onSubmit={(e) => {
            e.preventDefault()
            const next = (e.currentTarget.elements.namedItem("name") as HTMLInputElement).value.trim()
            if (next && next !== name) save({ name: next }, close)
            else close()
          }}
        >
          <label className="grid gap-1.5 text-sm">
            <span className="text-xs font-medium text-muted">Nome do projeto</span>
            <input
              name="name"
              defaultValue={name}
              maxLength={80}
              autoFocus
              autoComplete="off"
              className={inputClass}
            />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={removed}
              onChange={(e) => {
                setRemoved(e.target.checked)
                save({ ghostsInMetrics: !e.target.checked })
              }}
              className="size-4 accent-[var(--accent)]"
            />
            Remover fantasmas das métricas
          </label>
          <ErrorText error={error} />
        </form>
      )}
    </Popover>
  )
}
