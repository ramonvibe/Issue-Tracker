// R46: runs in <head> before first paint (no flash). The theme is the stored choice or, without one, the system's.
// External file on purpose: the CSP only allows script-src 'self'. localStorage may throw (iframe, partitioned storage).
;(() => {
  const root = document.documentElement
  const media = matchMedia("(prefers-color-scheme: dark)")
  const stored = () => {
    try {
      const t = localStorage.getItem("theme")
      return t === "dark" || t === "light" ? t : null
    } catch {
      return null
    }
  }
  const apply = () => {
    root.dataset.theme = stored() ?? (media.matches ? "dark" : "light")
  }
  apply()
  // Follow the system while no explicit choice is stored, and the choice made in another tab.
  media.addEventListener("change", apply)
  addEventListener("storage", apply)
})()
