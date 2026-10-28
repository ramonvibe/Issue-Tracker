import {
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react"
import { createPortal } from "react-dom"

// Without a background, so a pane surface can supply its own.
export const controlBase =
  "w-full rounded-lg border border-border text-sm text-text outline-none transition placeholder:text-muted focus:border-text/40 focus:ring-3 focus:ring-text/10"
const control = `${controlBase} bg-surface`
export const inputClass = `h-9 px-3 ${control}`
export const textareaClass = `px-3 py-2 ${control}`

export function Button({
  variant = "primary",
  className = "",
  ...props
}: ComponentProps<"button"> & { variant?: "primary" | "ghost" }) {
  const look =
    variant === "primary"
      ? "bg-accent text-accent-fg shadow-card hover:brightness-110 active:brightness-95"
      : "text-muted hover:bg-surface-2 hover:text-text"
  // Same-property utilities don't override by order in Tailwind, so drop the defaults the caller replaces.
  const size = `${/\b(h|size)-/.test(className) ? "" : "h-9"} ${/\bpx-/.test(className) ? "" : "px-3.5"}`
  return (
    <button
      className={`inline-flex shrink-0 items-center justify-center gap-2 rounded-lg text-sm font-medium transition disabled:opacity-60 ${size} ${look} ${className}`}
      {...props}
    />
  )
}

export function Field({ label, className = "", ...props }: { label: string } & ComponentProps<"input">) {
  return (
    <label className="grid gap-1.5 text-sm">
      <span className="text-xs font-medium text-muted">{label}</span>
      <input className={`${inputClass} ${className}`} {...props} />
    </label>
  )
}

export function ErrorText({ error }: { error: Error | null }) {
  return error ? (
    <p role="alert" className="text-sm text-danger">
      {error.message}
    </p>
  ) : null
}

export type ToastMessage = { text: string; tone: "error" | "ok"; action?: { label: string; run: () => void } }

// Floating message; errors are alerts, confirmations are polite status updates.
export function Toast({ message, onDismiss }: { message: ToastMessage | null; onDismiss: () => void }) {
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(onDismiss, message.tone === "error" || message.action ? 6000 : 2500)
    return () => clearTimeout(timer)
  }, [message, onDismiss])
  if (!message) return null
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-5 z-40 flex justify-center px-4">
      <div
        role={message.tone === "error" ? "alert" : "status"}
        className="pointer-events-auto flex max-w-lg animate-pop items-center gap-3 pane-strong rounded-xl px-4 py-3 text-sm"
      >
        <span
          aria-hidden="true"
          className={`size-2 shrink-0 rounded-full ${message.tone === "error" ? "bg-danger" : "bg-[var(--st-done)]"}`}
        />
        <span>{message.text}</span>
        {message.action && (
          <button
            type="button"
            onClick={() => {
              message.action?.run()
              onDismiss()
            }}
            className="font-medium text-accent hover:underline"
          >
            {message.action.label}
          </button>
        )}
        <button
          type="button"
          onClick={onDismiss}
          className="text-muted hover:text-text"
          aria-label="Fechar aviso"
        >
          ×
        </button>
      </div>
    </div>
  )
}

// The symbol #bh-mark lives in index.html; it inherits currentColor.
export function Logo({ size = 22, markOnlyOnPhone = false }: { size?: number; markOnlyOnPhone?: boolean }) {
  return (
    <span className="flex items-center gap-2 font-semibold tracking-tight">
      <svg aria-hidden="true" width={size} height={size} className="shrink-0">
        <use href="#bh-mark" />
      </svg>
      <span className={markOnlyOnPhone ? "max-sm:sr-only" : undefined}>Motion</span>
    </span>
  )
}

export function usePrefersReducedMotion() {
  const query = "(prefers-reduced-motion: reduce)"
  const [reduced, setReduced] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const media = matchMedia(query)
    const update = () => setReduced(media.matches)
    media.addEventListener("change", update)
    return () => media.removeEventListener("change", update)
  }, [])
  return reduced
}

type TriggerProps = {
  "data-trigger": true
  "aria-haspopup": "dialog"
  "aria-expanded": boolean
  onClick: () => void
}

// Small floating panel anchored to its trigger. It is portalled to <body> and positioned with `fixed`, so the
// scrolling columns never clip it. Esc closes only the popover (it stops the event), outside click closes it too.
export function Popover({
  trigger,
  children,
  align = "left",
  label,
  className = "",
}: {
  trigger: (props: TriggerProps) => ReactNode
  children: (close: () => void) => ReactNode
  align?: "left" | "right"
  label: string
  className?: string
}) {
  const [at, setAt] = useState<DOMRect | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const close = useCallback(() => {
    setAt(null)
    root.current?.querySelector<HTMLElement>("[data-trigger]")?.focus()
  }, [])
  const open = at !== null

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (!root.current?.contains(t) && !panel.current?.contains(t)) setAt(null)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      e.preventDefault()
      e.stopPropagation()
      close()
    }
    const dismiss = () => setAt(null)
    document.addEventListener("pointerdown", onDown)
    document.addEventListener("keydown", onKey, true)
    window.addEventListener("resize", dismiss)
    document.addEventListener("scroll", dismiss, true)
    return () => {
      document.removeEventListener("pointerdown", onDown)
      document.removeEventListener("keydown", onKey, true)
      window.removeEventListener("resize", dismiss)
      document.removeEventListener("scroll", dismiss, true)
    }
  }, [open, close])

  const flip = at !== null && at.bottom + 280 > window.innerHeight
  return (
    <div ref={root} className={`inline-flex ${className}`}>
      {trigger({
        "data-trigger": true,
        "aria-haspopup": "dialog",
        "aria-expanded": open,
        onClick: () => setAt(open ? null : (root.current?.getBoundingClientRect() ?? null)),
      })}
      {at &&
        createPortal(
          <div
            ref={panel}
            role="dialog"
            aria-label={label}
            data-popover-panel
            style={{
              top: flip ? undefined : at.bottom + 6,
              bottom: flip ? window.innerHeight - at.top + 6 : undefined,
              ...(align === "right"
                ? { right: Math.max(8, window.innerWidth - at.right) }
                : { left: Math.max(8, at.left) }),
            }}
            className="fixed z-50 max-h-[70dvh] min-w-48 max-w-[calc(100vw-1rem)] pane-strong animate-pop overflow-y-auto rounded-xl p-1.5"
          >
            {children(close)}
          </div>,
          document.body,
        )}
    </div>
  )
}

// The brand loader (docs/brand.md) at 40px; the classes and the #bh-blade symbol live in index.html.
export function Loader({ label = "Carregando" }: { label?: string }) {
  return (
    <div className="grid min-h-40 place-items-center">
      <svg
        viewBox="0 0 100 100"
        className="bh-loader size-10 text-text"
        fill="currentColor"
        role="progressbar"
        aria-label={label}
      >
        <circle className="bh-core" cx="50" cy="50" r="19" />
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <g key={i} transform={`rotate(${i * 60} 50 50)`}>
            <use className="bh-blade" href="#bh-blade" style={{ "--i": i } as CSSProperties} />
          </g>
        ))}
      </svg>
    </div>
  )
}
