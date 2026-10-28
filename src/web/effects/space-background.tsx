import { useEffect, useRef } from "react"
import { usePrefersReducedMotion } from "../ui.tsx"
import type { SpaceScene } from "./space-scene.ts"

let active: SpaceScene | null = null

// Spins the accretion disk up for a moment (called when a task reaches Concluído).
export const pulseSpace = () => active?.pulse()

// Full-screen three.js backdrop behind every page. three.js is fetched after first paint; without WebGL the
// page keeps its flat --bg.
export function SpaceBackground() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const reducedMotion = usePrefersReducedMotion()

  useEffect(() => {
    let disposed = false
    let scene: SpaceScene | null = null
    import("./space-scene.ts")
      .then(({ startSpaceScene }) => {
        if (disposed || !canvas.current) return
        scene = active = startSpaceScene(canvas.current, reducedMotion)
        canvas.current.dataset.ready = "true"
      })
      .catch(() => {})
    return () => {
      disposed = true
      scene?.dispose()
      if (active === scene) active = null
    }
  }, [reducedMotion])

  return (
    <canvas
      ref={canvas}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 size-full opacity-0 transition-opacity duration-1000 data-[ready=true]:opacity-100"
    />
  )
}
