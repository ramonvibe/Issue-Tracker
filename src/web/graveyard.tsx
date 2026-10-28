import { useQuery } from "@tanstack/react-query"
import { useEffect, useRef, useState } from "react"
import { api, unwrap } from "./api.ts"
import { STATUS_LABEL } from "./tasks.ts"
import { Button, ErrorText } from "./ui.tsx"

const day = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" })

// R37 R38: buried tasks, newest first. "Excluir" asks first and is the only place a task can be deleted.
export function Graveyard({
  projectId,
  onClose,
  onRestore,
  onDelete,
}: {
  projectId: number
  onClose: () => void
  onRestore: (number: number) => void
  onDelete: (number: number) => Promise<unknown>
}) {
  const list = useQuery({
    queryKey: ["graveyard", projectId],
    queryFn: () => unwrap(api.projects[":id"].graveyard.$get({ param: { id: String(projectId) } })),
  })
  const [confirming, setConfirming] = useState<{ number: number; title: string } | null>(null)
  const [error, setError] = useState<Error | null>(null)
  const drawer = useRef<HTMLElement>(null)
  useEffect(() => drawer.current?.focus(), [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      e.preventDefault()
      if (confirming) setConfirming(null)
      else onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })
  return (
    <>
      <div aria-hidden="true" className="fixed inset-0 z-30 bg-black/20" onClick={onClose} />
      <aside
        ref={drawer}
        tabIndex={-1}
        role="dialog"
        aria-label="Cemitério"
        className="fixed inset-y-0 right-0 z-40 grid w-full max-w-md animate-slide-in content-start gap-4 overflow-y-auto border-l border-border bg-surface p-6 shadow-float outline-none"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Cemitério</h2>
          <button
            type="button"
            onClick={onClose}
            className="text-sm text-muted hover:text-text"
            aria-label="Fechar cemitério"
          >
            Esc
          </button>
        </div>
        <ErrorText error={list.error ?? error} />
        {list.data?.length === 0 && (
          <p className="text-sm text-muted">Nada enterrado. Tecle # num card para enterrá-lo.</p>
        )}
        <ul className="grid gap-2.5">
          {list.data?.map((t) => (
            <li key={t.number} className="grid gap-2 rounded-xl border border-border p-3.5">
              <div className="flex items-baseline gap-2">
                <span className="font-mono text-[0.7rem] text-muted">#{t.number}</span>
                <span className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere]">{t.title}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted">
                  {STATUS_LABEL[t.status]}
                  {t.archivedAt ? ` · enterrada em ${day.format(new Date(t.archivedAt))}` : ""}
                </span>
                <span className="flex gap-1">
                  <Button variant="ghost" className="h-8 px-2.5" onClick={() => onRestore(t.number)}>
                    Ressuscitar
                  </Button>
                  <Button
                    variant="ghost"
                    className="h-8 px-2.5 text-danger hover:text-danger"
                    onClick={() => setConfirming({ number: t.number, title: t.title })}
                  >
                    Excluir
                  </Button>
                </span>
              </div>
            </li>
          ))}
        </ul>
      </aside>
      {confirming && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/30 px-4">
          <div
            role="alertdialog"
            aria-label="Confirmar exclusão"
            className="grid w-full max-w-sm animate-pop gap-4 rounded-2xl border border-border bg-surface p-5 shadow-float"
          >
            <p className="text-sm">
              Excluir <b>#{confirming.number}</b> de vez? O histórico dela também some e não dá para desfazer.
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setConfirming(null)}>
                Cancelar
              </Button>
              <Button
                autoFocus
                className="bg-danger text-white"
                onClick={() => {
                  const { number } = confirming
                  setConfirming(null)
                  onDelete(number).catch(setError)
                }}
              >
                Excluir
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
