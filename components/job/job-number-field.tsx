import { Input } from '@/components/ui/input'

// The Job number box. It holds no state and fetches nothing: the Accept dialog and the Create job banner own both.
export function JobNumberField({ text, error, note, onChange }: {
  text: string; error: string | null; note: string | null; onChange: (text: string) => void
}) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      Job number
      <Input inputMode="text" autoComplete="off" className="h-8 w-40" aria-invalid={error !== null} value={text} onChange={(e) => onChange(e.target.value)} />
      {(error ?? note) && <span role="alert" className={error ? 'text-destructive' : 'text-muted-foreground'}>{error ?? note}</span>}
    </label>
  )
}
