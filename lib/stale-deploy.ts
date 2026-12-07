// A page left open across a deploy still calls the old build's server functions; the new server no longer knows them
// and answers "Server Action … was not found on the server". Only a reload fixes it.
export function isStaleDeployError(e: unknown): boolean {
  const m = e instanceof Error ? e.message : String(e ?? '')
  return /Server Action "?[0-9a-f]+"? was not found on the server|Failed to find Server Action/i.test(m)
}
