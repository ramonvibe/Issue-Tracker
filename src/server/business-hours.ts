// R24: cycle time counts only business hours: Monday to Friday, 08:30–18:00 in São Paulo.
// shortcut: no holidays; add a holiday list here if the team asks for it.
const TIME_ZONE = "America/Sao_Paulo"
const DAY = 86_400_000
const OPEN = 8.5 * 3_600_000
const CLOSE = 18 * 3_600_000

const localDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
})
const offsetName = new Intl.DateTimeFormat("en-US", { timeZone: TIME_ZONE, timeZoneName: "longOffset" })

// São Paulo's UTC offset at `at`, in ms (e.g. -3h). Read from Intl so a return of DST would still be right.
function offsetAt(at: number) {
  const name = offsetName.formatToParts(at).find((p) => p.type === "timeZoneName")?.value ?? "GMT"
  const m = /GMT([+-])(\d{2}):(\d{2})/.exec(name)
  return m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 3_600_000 + Number(m[3]) * 60_000) : 0
}

// Milliseconds of business time inside [start, end).
export function businessMs(start: number, end: number) {
  let total = 0
  // Walk São Paulo calendar days; `day` is that date at 00:00 UTC, used as a label.
  for (let day = Date.parse(localDate.format(start)); day <= end + DAY; day += DAY) {
    const weekday = new Date(day).getUTCDay()
    if (weekday === 0 || weekday === 6) continue
    const offset = offsetAt(day + 12 * 3_600_000)
    const open = day + OPEN - offset
    const close = day + CLOSE - offset
    total += Math.max(0, Math.min(end, close) - Math.max(start, open))
  }
  return total
}
