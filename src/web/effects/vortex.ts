// Entry point for the 3D "task done" effect. three.js is only fetched the first time the effect is needed
// (or when the board is idle, via preloadVortex), so it never delays the board.
type Vortex = { play(rect: DOMRect): void }

let vortex: Promise<Vortex | null> | null = null
const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches

function load() {
  vortex ??= import("./vortex-scene.ts")
    .then((m) => m.createVortex())
    // No WebGL (old GPU, locked-down browser): the board just works without the effect.
    .catch(() => null)
  return vortex
}

export function preloadVortex() {
  if (reducedMotion()) return
  const idle = window.requestIdleCallback ?? ((cb: () => void) => setTimeout(cb, 1500))
  idle(() => void load())
}

export function playVortex(rect: DOMRect) {
  if (reducedMotion()) return
  void load().then((v) => v?.play(rect))
}
