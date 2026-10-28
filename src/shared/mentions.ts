// R6: `@handle` at the start or after a space assigns the task. The last known mention wins and every known
// mention leaves the title; unknown handles stay as plain text.
const MENTION = /(^|\s)@([a-z0-9._-]{2,30})(?=\s|$)/gi

export function parseMentions(raw: string, handles: readonly string[]) {
  const known = new Set(handles.map((h) => h.toLowerCase()))
  let assignee: string | null = null
  const title = raw
    .replace(MENTION, (match, lead: string, handle: string) => {
      // "@ana." at the end of a sentence: the trailing punctuation is not part of the handle.
      const bare = handle.toLowerCase().replace(/[._-]+$/, "")
      if (!known.has(bare)) return match
      assignee = bare
      return lead + handle.slice(bare.length)
    })
    .replace(/\s+/g, " ")
    .trim()
  return { title, assignee: assignee as string | null }
}

// The `@partial` being typed right before the caret, for the autocomplete (R7).
export function mentionAt(text: string, caret: number) {
  const m = /(^|\s)@([a-z0-9._-]{0,30})$/i.exec(text.slice(0, caret))
  return m ? { query: (m[2] as string).toLowerCase(), start: caret - (m[2] as string).length - 1 } : null
}
