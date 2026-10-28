// URL search params of the board (R18) and of the metrics page (R29). TanStack Router JSON-parses values,
// so `?v=3` arrives as the number 3 and `?v=all` as the string "all".
export type View = number | "all"
export type Person = number | "none" | "all"

const id = (value: unknown) => {
  const n = typeof value === "string" ? Number(value) : value
  return typeof n === "number" && Number.isSafeInteger(n) && n > 0 ? n : undefined
}
const view = (value: unknown): View | undefined => (value === "all" ? "all" : id(value))

// R41: `tag` filters the whole board by one tag. The router JSON-parses values, so `?tag=true` arrives as a boolean.
const tagParam = (value: unknown) => {
  const t = typeof value === "boolean" ? String(value) : value
  return typeof t === "string" && /^[a-z][a-z0-9_-]{0,29}$/.test(t) ? t : undefined
}

export const boardSearch = (search: Record<string, unknown>): { v?: View; tag?: string } => {
  const v = view(search.v)
  const tag = tagParam(search.tag)
  return { ...(v === undefined ? {} : { v }), ...(tag === undefined ? {} : { tag }) }
}

export const metricsSearch = (search: Record<string, unknown>): { v?: View; p?: Person } => {
  const v = view(search.v)
  const p: Person | undefined = search.p === "none" || search.p === "all" ? search.p : id(search.p)
  return { ...(v === undefined ? {} : { v }), ...(p === undefined ? {} : { p }) }
}
