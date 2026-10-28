// R40: `#tag` (starting with a letter, so "#12" stays a task reference) tags the task and leaves the title.
// Tags are stored lowercase, without duplicates, in the order typed.
const TAG = /(^|\s)#([a-z][a-z0-9_-]{0,29})(?=\s|$)/gi

export function parseTags(raw: string) {
  const tags: string[] = []
  const title = raw
    .replace(TAG, (_, lead: string, tag: string) => {
      const t = tag.toLowerCase()
      if (!tags.includes(t)) tags.push(t)
      return lead
    })
    .replace(/\s+/g, " ")
    .trim()
  return { title, tags }
}

// The `#partial` being typed right before the caret, for the autocomplete of existing tags.
export function tagAt(text: string, caret: number) {
  const m = /(^|\s)#([a-z][a-z0-9_-]{0,29}|)$/i.exec(text.slice(0, caret))
  return m ? { query: (m[2] as string).toLowerCase(), start: caret - (m[2] as string).length - 1 } : null
}
