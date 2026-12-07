// A section the person can read but not change: one line saying so, and every control inside switched off (a disabled
// fieldset). The database refuses the write anyway; this only keeps the screen honest.
export function ViewOnly({ can, children }: { can: boolean; children: React.ReactNode }) {
  if (can) return <>{children}</>
  return (
    <>
      <p role="note" className="flex flex-wrap items-center gap-2 text-sm text-ink-muted max-sm:text-base">
        <span className="rounded-[5px] bg-sunken px-1.5 py-0.5 text-xs font-semibold text-ink-muted max-sm:text-sm">View only</span>
        Only people who can change settings can edit this.
      </p>
      <fieldset disabled className="m-0 flex min-w-0 flex-col gap-4 border-0 p-0">{children}</fieldset>
    </>
  )
}
