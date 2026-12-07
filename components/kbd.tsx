// A keyboard hint. Hidden below lg: phones and tablets have no keyboard shortcuts to show.
export function Kbd({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <kbd className={`hidden min-w-[18px] items-center justify-center rounded-[5px] border border-line bg-surface px-[5px] py-[3px] font-mono text-[11px] leading-none font-semibold text-ink-muted shadow-[0_1px_0_var(--line)] lg:inline-flex ${className}`}>
      {children}
    </kbd>
  )
}
