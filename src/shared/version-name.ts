// R20: bump the last number in the name (v1 → v2, v1.3 → v1.4, 2026.09 → 2026.10); no number → append ".1".
export function nextVersionName(name: string) {
  const m = /^(.*?)(\d+)(\D*)$/.exec(name)
  if (!m) return `${name}.1`
  const [, head, digits, tail] = m as unknown as [string, string, string, string]
  return `${head}${String(Number(digits) + 1).padStart(digits.length, "0")}${tail}`
}
