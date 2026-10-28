// The "task crosses the event horizon" effect: the logo's six blades spiral into a core that swells as it
// swallows them and then collapses, with a ring of particles pulled in behind. Loaded on demand (see vortex.ts).
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  Points,
  PointsMaterial,
  Scene,
  Shape,
  ShapeGeometry,
  WebGLRenderer,
} from "three"

const DURATION = 820
const PARTICLES = 90

type Effect = {
  start: number
  group: Group
  core: Mesh
  blades: Group
  points: Points
  seeds: { radius: number; angle: number; speed: number }[]
  size: number
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
const clamp = (t: number) => Math.min(Math.max(t, 0), 1)

// The blade outline lives once, in index.html (#bh-blade), as absolute M/L commands in a 100×100 box.
function bladeShape() {
  const d = document.getElementById("bh-blade")?.getAttribute("d") ?? ""
  const xy = (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number)
  const shape = new Shape()
  for (let i = 0; i + 1 < xy.length; i += 2) {
    const x = (xy[i] as number) - 50
    const y = 50 - (xy[i + 1] as number) // SVG y grows down, the scene's y grows up
    i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)
  }
  return new ShapeGeometry(shape)
}

export function createVortex() {
  const canvas = document.createElement("canvas")
  canvas.setAttribute("aria-hidden", "true")
  canvas.dataset.effect = "vortex"
  canvas.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:60"
  document.body.append(canvas)

  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "low-power" })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  const scene = new Scene()
  const camera = new OrthographicCamera(0, 1, 0, -1, -10, 10)
  const resize = () => {
    renderer.setSize(window.innerWidth, window.innerHeight, false)
    // Pixel space with y up: a DOM point (x, y) sits at (x, -y).
    Object.assign(camera, { left: 0, right: window.innerWidth, top: 0, bottom: -window.innerHeight })
    camera.updateProjectionMatrix()
  }
  window.addEventListener("resize", resize)
  resize()

  const blade = bladeShape()
  const circle = new CircleGeometry(19, 48)
  const effects: Effect[] = []
  let frame = 0

  const css = getComputedStyle(document.documentElement)
  const color = (name: string, fallback: string) => new Color(css.getPropertyValue(name).trim() || fallback)

  function play(rect: DOMRect) {
    const ink = color("--text", "#121216")
    const glow = color("--accent", "#c2410c")
    // The logo is drawn in a 100-unit box; make it a bit taller than the card, at least 96 px.
    const size = Math.max(rect.height * 1.4, 96) / 100
    const group = new Group()
    group.position.set(rect.left + rect.width / 2, -(rect.top + rect.height / 2), 0)
    group.scale.setScalar(size)

    const material = new MeshBasicMaterial({ color: ink, transparent: true, side: DoubleSide })
    const blades = new Group()
    for (let k = 0; k < 6; k++) {
      const mesh = new Mesh(blade, material)
      mesh.rotation.z = (-k * Math.PI) / 3
      blades.add(mesh)
    }
    const core = new Mesh(circle, material)

    const positions = new Float32Array(PARTICLES * 3)
    const geometry = new BufferGeometry()
    geometry.setAttribute("position", new BufferAttribute(positions, 3))
    const points = new Points(
      geometry,
      new PointsMaterial({
        color: glow,
        size: 3,
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false,
      }),
    )
    const seeds = Array.from({ length: PARTICLES }, () => ({
      radius: 45 + Math.random() * 45,
      angle: Math.random() * Math.PI * 2,
      speed: 0.6 + Math.random() * 0.8,
    }))
    group.add(points, blades, core)
    scene.add(group)
    effects.push({ start: performance.now(), group, core, blades, points, seeds, size })
    if (!frame) frame = requestAnimationFrame(render)
  }

  function render(now: number) {
    for (let i = effects.length - 1; i >= 0; i--) {
      const e = effects[i] as Effect
      const t = clamp((now - e.start) / DURATION)
      // 0 → 0.55: blades spiral in while the core swells; 0.55 → 1: the core collapses to nothing.
      const inward = ease(clamp(t / 0.55))
      e.blades.rotation.z = -inward * Math.PI * 1.7
      e.blades.scale.setScalar(1 - 0.85 * inward)
      e.core.scale.setScalar(t < 0.55 ? 0.4 + 0.9 * inward : 1.3 * (1 - ease(clamp((t - 0.55) / 0.45))))
      const material = e.core.material as MeshBasicMaterial
      material.opacity = 0.92 * (1 - clamp((t - 0.75) / 0.25))

      const pos = e.points.geometry.getAttribute("position") as BufferAttribute
      e.seeds.forEach((s, j) => {
        const pull = ease(clamp((t * s.speed) / 0.7))
        const r = s.radius * (1 - pull)
        // Closer to the core, faster around it (angular speed grows as the radius shrinks).
        const a = s.angle - pull * (2 + 40 / (r + 12))
        pos.setXYZ(j, Math.cos(a) * r, Math.sin(a) * r, 0)
      })
      pos.needsUpdate = true
      ;(e.points.material as PointsMaterial).opacity = 1 - clamp((t - 0.6) / 0.4)
      ;(e.points.material as PointsMaterial).size = 3 * Math.max(e.size, 1)

      if (t >= 1) {
        scene.remove(e.group)
        e.points.geometry.dispose()
        ;(e.points.material as PointsMaterial).dispose()
        material.dispose()
        effects.splice(i, 1)
      }
    }
    renderer.render(scene, camera)
    // Idle when nothing plays: the canvas stays transparent and costs nothing.
    frame = effects.length ? requestAnimationFrame(render) : 0
  }

  return { play }
}
