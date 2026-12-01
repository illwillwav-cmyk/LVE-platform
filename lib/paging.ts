// PostgREST returns at most 1000 rows per request (max_rows, the same on the hosted project), with no error.
const PAGE = 1000

// Fetches every page of a list: `page(from, to)` must be the query with a unique last sort key (add .order('id')),
// ending in .range(from, to). Stops at the first short page.
// shortcut: loads the whole list into the browser; move to server-side search and paging when lists reach tens of thousands of rows.
export async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1)
    if (error) throw error
    rows.push(...data!)
    if (data!.length < PAGE) return rows
  }
}

// An update over many ids puts them all in the URL (id=in.(…), about 40 bytes each) and the gateway refuses one
// over about 8 KB, so they go 100 at a time.
const CHUNK = 100

export class PartlySavedError extends Error {
  constructor(readonly saved: number, readonly cause: unknown) {
    super(`Only ${saved} rows were updated`)
  }
}

// Runs `update` over the ids in chunks, one after another. Each chunk is one statement, so a failed chunk changes
// nothing; the error carries how many rows earlier chunks already updated.
export async function updateInChunks(
  ids: string[],
  update: (chunk: string[]) => PromiseLike<{ data: unknown[] | null; error: unknown }>,
): Promise<void> {
  let saved = 0
  for (let i = 0; i < ids.length; i += CHUNK) {
    const chunk = ids.slice(i, i + CHUNK)
    const { data, error } = await update(chunk)
    saved += data?.length ?? 0
    if (error || data!.length !== chunk.length) throw new PartlySavedError(saved, error)
  }
}
