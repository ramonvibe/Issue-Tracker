// URL search params of the board (R18) and of the metrics page (R29). TanStack Router JSON-parses values,
// so `?v=3` arrives as the number 3 and `?v=all` as the string "all".
export type View = number | "all"
export type Person = number | "none" | "all"

const id = (value: unknown) => {
  const n = typeof value === "string" ? Number(value) : value
  return typeof n === "number" && Number.isSafeInteger(n) && n > 0 ? n : undefined
}
const view = (value: unknown): View | undefined => (value === "all" ? "all" : id(value))

export const boardSearch = (search: Record<string, unknown>): { v?: View } => {
  const v = view(search.v)
  return v === undefined ? {} : { v }
}

export const metricsSearch = (search: Record<string, unknown>): { v?: View; p?: Person } => {
  const v = view(search.v)
  const p: Person | undefined = search.p === "none" || search.p === "all" ? search.p : id(search.p)
  return { ...(v === undefined ? {} : { v }), ...(p === undefined ? {} : { p }) }
}
