const HOUR = 3_600_000
const DAY = 24 * HOUR
const number = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1, minimumFractionDigits: 1 })

// R25: hours below one day, days above, one decimal. R30: no data is "—", never 0.
export function formatDuration(ms: number | null) {
  if (ms === null) return "—"
  return ms < DAY ? `${number.format(ms / HOUR)} h` : `${number.format(ms / DAY)} d`
}
