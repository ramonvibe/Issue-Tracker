import { useSyncExternalStore } from "react"

type Theme = "light" | "dark"

// R46: the source of truth is <html data-theme>, set before paint by public/theme.js.
const read = (): Theme => (document.documentElement.dataset.theme === "dark" ? "dark" : "light")
function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] })
  return () => observer.disconnect()
}

export function setTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme
  try {
    localStorage.setItem("theme", theme)
  } catch {
    // Storage blocked: the choice lasts until the page is closed.
  }
}

// The label names the theme a click switches to; aria-pressed is true while the dark theme is on.
export function ThemeToggle({ className = "" }: { className?: string }) {
  const theme = useSyncExternalStore(subscribe, read, () => "light" as Theme)
  const dark = theme === "dark"
  return (
    <button
      type="button"
      aria-label={dark ? "Tema claro" : "Tema escuro"}
      title={dark ? "Tema claro" : "Tema escuro"}
      aria-pressed={dark}
      onClick={() => setTheme(dark ? "light" : "dark")}
      className={`inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-muted transition hover:bg-surface-2 hover:text-text ${className}`}
    >
      <svg
        aria-hidden="true"
        width="16"
        height="16"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {dark ? (
          <>
            <circle cx="8" cy="8" r="2.8" />
            <path d="M8 1.6v1.5M8 12.9v1.5M1.6 8h1.5M12.9 8h1.5M3.5 3.5l1 1M11.5 11.5l1 1M12.5 3.5l-1 1M4.5 11.5l-1 1" />
          </>
        ) : (
          <path d="M13.5 9.6A5.7 5.7 0 0 1 6.4 2.5a5.7 5.7 0 1 0 7.1 7.1z" />
        )}
      </svg>
    </button>
  )
}
