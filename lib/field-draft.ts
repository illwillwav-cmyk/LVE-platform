// Crew-safe: no imports. Unsent text a tech typed into a field form (a note, a material request), kept in this
// phone's storage so a Back swipe, a call or iOS dropping the app doesn't lose it, like check-out's draft
// (lib/checkout.ts). Per form, tech and job, so a shared phone never hands one tech another's words. Text only:
// photos can't go in storage, and these forms hold no prices.
export type FieldDraft = Record<string, string | null>

export const fieldDraftKey = (form: 'note' | 'request', userId: string, jobId: string) => `lve.draft.${form}.${userId}.${jobId}`

export function loadFieldDraft(key: string): FieldDraft {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? '{}')
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return Object.fromEntries(Object.entries(parsed).filter(([, v]) => typeof v === 'string' || v === null)) as FieldDraft
  } catch {
    return {}
  }
}

// An empty form (nothing typed, or just sent and cleared) removes the draft.
export function saveFieldDraft(key: string, d: FieldDraft): void {
  try {
    if (Object.values(d).every((v) => !v)) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(d))
  } catch {
    // Storage unavailable or full: the form still works in memory.
  }
}
