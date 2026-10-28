const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const hoursMinutes = (ms: number) => {
  const minutes = Math.round(ms / MINUTE)
  if (minutes < 1) return "<1min"
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return h === 0 ? `${m}min` : m === 0 ? `${h}h` : `${h}h ${m}min`
}

// R25 (calendar time, e.g. lead time): "45min", "3h 20min", "2d 12h". R30: no data is "—", never 0.
export function formatDuration(ms: number | null) {
  if (ms === null) return "—"
  if (ms < DAY) return hoursMinutes(ms)
  const hours = Math.round(ms / HOUR)
  const d = Math.floor(hours / 24)
  const h = hours % 24
  return h === 0 ? `${d}d` : `${d}d ${h}h`
}

// R25 (business hours, e.g. cycle time): always hours and minutes, since a "day" would be ambiguous.
export function formatBusiness(ms: number | null) {
  return ms === null ? "—" : hoursMinutes(ms)
}
