// The app backdrop: a slow starfield and, off to the right, the accretion disk of a black hole (the logo,
// seen at an angle); in light mode the same disk is drawn in ink. Decoration only: no information lives here. Loaded on demand by SpaceBackground.
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  NormalBlending,
  PerspectiveCamera,
  Points,
  PointsMaterial,
  Scene,
  SphereGeometry,
  WebGLRenderer,
} from "three"

const STARS = 900
const DISK = 2600
const FRAME_MS = 33 // ~30 fps is plenty for a backdrop and halves the GPU cost

export type SpaceScene = { pulse(): void; dispose(): void }

// Soft round sprite, so points are glowing dots instead of squares.
function dotTexture() {
  const size = 64
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = size
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  g.addColorStop(0, "rgba(255,255,255,1)")
  g.addColorStop(0.35, "rgba(255,255,255,0.55)")
  g.addColorStop(1, "rgba(255,255,255,0)")
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)
  return new CanvasTexture(canvas)
}

function palette() {
  const css = getComputedStyle(document.documentElement)
  const color = (name: string, fallback: string) => new Color(css.getPropertyValue(name).trim() || fallback)
  return {
    dark: document.documentElement.dataset.theme === "dark",
    bg: color("--bg", "#05060b"),
    star: color("--space-star", "#c9d2ff"),
    glow: color("--space-glow", "#8b72ff"),
    doing: color("--st-doing", "#6f8cff"),
    ink: color("--text", "#0b0d17"),
    muted: color("--muted", "#545b72"),
  }
}

export function startSpaceScene(canvas: HTMLCanvasElement, reducedMotion: boolean): SpaceScene {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: false, powerPreference: "low-power" })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
  const scene = new Scene()
  const camera = new PerspectiveCamera(55, 1, 0.1, 200)
  camera.position.set(0, 0, 30)
  const sprite = dotTexture()

  // Starfield: a deep shell of points that turns very slowly.
  const starPositions = new Float32Array(STARS * 3)
  for (let i = 0; i < STARS; i++) {
    const r = 40 + Math.random() * 60
    const theta = Math.random() * Math.PI * 2
    const phi = Math.acos(2 * Math.random() - 1)
    starPositions.set(
      [
        r * Math.sin(phi) * Math.cos(theta),
        r * Math.sin(phi) * Math.sin(theta),
        -Math.abs(r * Math.cos(phi)),
      ],
      i * 3,
    )
  }
  const starGeometry = new BufferGeometry()
  starGeometry.setAttribute("position", new BufferAttribute(starPositions, 3))
  const starMaterial = new PointsMaterial({ size: 0.55, map: sprite, transparent: true, depthWrite: false })
  const stars = new Points(starGeometry, starMaterial)
  scene.add(stars)

  // Accretion disk: particles on a flattened spiral, inner ones orbit faster (Kepler-ish), tinted from the
  // inner edge to the rim (see applyPalette).
  const disk = new Group()
  disk.position.set(22, 17, -12)
  disk.rotation.set(-0.75, 0.35, 0.3)
  const radii = new Float32Array(DISK)
  const angles = new Float32Array(DISK)
  const diskPositions = new Float32Array(DISK * 3)
  const diskColors = new Float32Array(DISK * 3)
  const diskGeometry = new BufferGeometry()
  diskGeometry.setAttribute("position", new BufferAttribute(diskPositions, 3))
  diskGeometry.setAttribute("color", new BufferAttribute(diskColors, 3))
  for (let i = 0; i < DISK; i++) {
    radii[i] = 3.2 + Math.random() ** 1.6 * 13
    angles[i] = Math.random() * Math.PI * 2
  }
  const diskMaterial = new PointsMaterial({
    size: 0.32,
    map: sprite,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
  })
  disk.add(new Points(diskGeometry, diskMaterial))
  const core = new Mesh(new SphereGeometry(2.6, 32, 16), new MeshBasicMaterial())
  disk.add(core)
  scene.add(disk)

  let colors = palette()
  const applyPalette = () => {
    colors = palette()
    starMaterial.color.copy(colors.dark ? colors.star : colors.ink)
    starMaterial.opacity = colors.dark ? 0.9 : 0.6
    // Additive light vanishes on a white page, so light mode paints the particles normally.
    const blending = colors.dark ? AdditiveBlending : NormalBlending
    starMaterial.blending = diskMaterial.blending = blending
    diskMaterial.opacity = colors.dark ? 0.95 : 0.5
    diskMaterial.size = colors.dark ? 0.32 : 0.36
    // Dark: a glowing disk. Light: the same disk drawn in ink. Either way the hole is the page colour, so no
    // solid shape ever sits behind text.
    ;(core.material as MeshBasicMaterial).color.copy(colors.bg)
    const [inner, outer] = colors.dark ? [colors.glow, colors.doing] : [colors.ink, colors.muted]
    const tint = new Color()
    for (let i = 0; i < DISK; i++) {
      tint.copy(inner).lerp(outer, ((radii[i] as number) - 3.2) / 13)
      diskColors.set([tint.r, tint.g, tint.b], i * 3)
    }
    ;(diskGeometry.getAttribute("color") as BufferAttribute).needsUpdate = true
    starMaterial.needsUpdate = diskMaterial.needsUpdate = true
  }
  applyPalette()
  const themeObserver = new MutationObserver(() => {
    applyPalette()
    if (reducedMotion && !frame) render(performance.now(), true)
  })
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] })

  const resize = () => {
    const { clientWidth: w, clientHeight: h } = canvas
    if (!w || !h) return
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    // Narrow screens: pull the disk toward the centre so it stays in view.
    disk.position.x = w < 700 ? 9 : 22
    camera.updateProjectionMatrix()
  }
  const resizeObserver = new ResizeObserver(() => {
    resize()
    if (reducedMotion && !frame) render(performance.now(), true)
  })
  resizeObserver.observe(canvas)
  resize()

  const pointer = { x: 0, y: 0, lx: 0, ly: 0 }
  const onPointer = (e: PointerEvent) => {
    pointer.x = (e.clientX / window.innerWidth) * 2 - 1
    pointer.y = (e.clientY / window.innerHeight) * 2 - 1
  }
  window.addEventListener("pointermove", onPointer, { passive: true })

  let frame = 0
  let last = 0
  let time = 0
  let boost = 0 // pulse(): a burst of spin when a task crosses the horizon

  function render(now: number, force = false) {
    if (!force && now - last < FRAME_MS) {
      frame = requestAnimationFrame(render)
      return
    }
    const dt = Math.min((now - last) / 1000, 0.1)
    last = now
    if (!reducedMotion) {
      boost *= 0.94
      time += dt * (1 + boost * 6)
      pointer.lx += (pointer.x - pointer.lx) * 0.04
      pointer.ly += (pointer.y - pointer.ly) * 0.04
    }
    camera.position.x = pointer.lx * 1.4
    camera.position.y = -pointer.ly * 0.9
    camera.lookAt(0, 0, 0)
    stars.rotation.z = time * 0.006
    for (let i = 0; i < DISK; i++) {
      const r = radii[i] as number
      const a = (angles[i] as number) + time * (2.2 / r ** 1.2)
      diskPositions.set([Math.cos(a) * r, Math.sin(a) * r, Math.sin(a * 3 + r) * 0.12], i * 3)
    }
    ;(diskGeometry.getAttribute("position") as BufferAttribute).needsUpdate = true
    renderer.render(scene, camera)
    frame = reducedMotion || document.hidden ? 0 : requestAnimationFrame(render)
  }
  const onVisibility = () => {
    if (!document.hidden && !frame && !reducedMotion) frame = requestAnimationFrame(render)
  }
  document.addEventListener("visibilitychange", onVisibility)
  frame = requestAnimationFrame((now) => render(now, true))

  return {
    pulse() {
      boost = 1
    },
    dispose() {
      cancelAnimationFrame(frame)
      themeObserver.disconnect()
      resizeObserver.disconnect()
      window.removeEventListener("pointermove", onPointer)
      document.removeEventListener("visibilitychange", onVisibility)
      starGeometry.dispose()
      diskGeometry.dispose()
      starMaterial.dispose()
      diskMaterial.dispose()
      sprite.dispose()
      renderer.dispose()
    },
  }
}
