// How current LVE's copy of Jobber is: as old as the older of customers and the jobs list (schedule and status), which the
// automatic sync refreshes daily and hourly. Stale (red) once over 24 hours old, or while either was never imported.
// Job details (time, costs) are re-read over days, so their time is shown on its own and never turns the line red.
export function jobberDataAsOf(s: { customersSyncedAt: string | null; jobsSyncedAt: string | null; detailsSyncedAt: string | null }, now = Date.now()) {
  const detailsAsOf = s.detailsSyncedAt
  if (!s.customersSyncedAt || !s.jobsSyncedAt) return { asOf: null, stale: true, detailsAsOf }
  const oldest = Math.min(Date.parse(s.customersSyncedAt), Date.parse(s.jobsSyncedAt))
  return { asOf: new Date(oldest).toISOString(), stale: now - oldest > 86_400_000, detailsAsOf }
}
