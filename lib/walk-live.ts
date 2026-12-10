// Several people on one walk at once (design 2026-12-09-lve-walk-multi-assignee): each field and row saves on its own,
// and what lands from others never replaces what is being typed here. Crew-safe: no money.
import type { WalkItemCategory } from '@/lib/job-walks'

// A text field's draft: null while it follows the saved value; the typing from the first keystroke until it is saved.
export type Draft = string | null
export const liveShown = (saved: string, draft: Draft): string => draft ?? saved
// On blur: the text to save, or null when there is nothing new.
export const toSave = (saved: string, draft: Draft): string | null => (draft !== null && draft !== saved ? draft : null)
// A save of `sent` finished: back to following the saved value, unless it was typed on since (that waits for its blur).
export const afterSaved = (draft: Draft, sent: string): Draft => (draft === sent ? null : draft)

// The item form as typed.
export interface WalkItemForm {
  itemId: string | null; category: WalkItemCategory; locationLabel: string; description: string; manufacturer: string
  partNumber: string; unit: string; quantity: string; cableRunFt: string; mountNotes: string; estHours: string
}

export function walkItemFields(f: WalkItemForm) {
  return {
    item_id: f.itemId,
    category: f.category,
    location_label: f.locationLabel.trim(),
    description: f.description.trim(),
    manufacturer: f.manufacturer.trim(),
    part_number: f.partNumber.trim(),
    unit: f.unit.trim() || 'ea',
    quantity: Math.max(0, Number(f.quantity) || 1),
    cable_run_ft: f.cableRunFt ? Math.max(0, Number(f.cableRunFt) || 0) : null,
    mount_notes: f.mountNotes.trim(),
    est_hours: Math.max(0, Number(f.estHours) || 0),
  }
}

// The fields of `next` that differ from `base` (the row as it was when the edit began): an edit sends only these, so
// another person's change to a different field of the same row survives.
export function changedFields<T extends object>(base: T, next: T): Partial<T> {
  return Object.fromEntries(Object.entries(next).filter(([k, v]) => base[k as keyof T] !== v)) as Partial<T>
}
