'use client'

import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { PdfImport, type StoreSheet } from '@/components/takeoff/pdf-import'
import type { Json } from '@/lib/database.types'
import { planPinsKey } from '@/lib/plans'
import { createClient } from '@/lib/supabase/client'
import { storeTiles } from '@/lib/takeoff/import'
import { SheetNamesDialog } from './sheet-menu'

// Office and leads: add PDF sheets to a job's plans (the takeoff importer, ticking pages). Each ticked page is drawn into
// jobs/<job>/<sheet>/…, then recorded with add_job_sheet under one job_plan_uploads row per picked file (made when the
// first sheet is stored, so a cancelled first sheet leaves no row). Afterwards the new sheets can be numbered and titled.
// Re-adding the same file makes another upload. Loaded by the office job page and /field only, not /my.
export function UploadPlans({ jobId, readOnly }: { jobId: string; readOnly: boolean }) {
  const queryClient = useQueryClient()
  const uploads = useRef(new WeakMap<File, Promise<string>>())   // one upload row per pick (a new File each time)
  const [added, setAdded] = useState<{ id: string; sheet_number: string; title: string }[] | null>(null)
  const prefix = `jobs/${jobId}`

  const uploadOf = (file: File, pageCount: number) => {
    let p = uploads.current.get(file)
    if (!p) {
      const id = crypto.randomUUID()
      p = Promise.resolve(createClient().from('job_plan_uploads')
        .insert({ id, job_id: jobId, file_name: file.name, size_bytes: file.size, page_count: pageCount }))
        .then(({ error }) => { if (error) throw new Error(`${file.name} could not be recorded: ${error.message}`); return id })
      p.catch(() => uploads.current.delete(file))   // a Retry tries again
      uploads.current.set(file, p)
    }
    return p
  }

  const store: StoreSheet = async ({ file, pageCount }, sheet, draw, o) => {
    const db = createClient()
    const images = await storeTiles(db, prefix, sheet, draw, o)
    const { data, error } = await db.rpc('add_job_sheet', {
      p_job: jobId, p_upload: await uploadOf(file, pageCount), p_sheet_id: sheet.id, p_page_no: sheet.pageNo,
      p_meta: { images, page_box: sheet.geom.view, page_rotate: sheet.geom.rotate, user_unit: sheet.geom.userUnit,
        sheet_number: sheet.name } as unknown as Json,
    })
    if (error) throw new Error(`${sheet.name} could not be recorded: ${error.message}`)
    return data
  }

  return (
    <>
      <PdfImport label="Upload sheets" className="max-lg:min-h-11 max-lg:px-3 max-md:text-base" readOnly={readOnly} prefix={prefix} imported={() => new Set()} store={store}
        onSheetDone={() => void queryClient.invalidateQueries({ queryKey: planPinsKey(jobId) })}
        onFinished={(sheets) => setAdded(sheets.map((s) => ({ id: s.id, sheet_number: s.name, title: '' })))} />
      {added && <SheetNamesDialog jobId={jobId} sheets={added} onClose={() => setAdded(null)} />}
    </>
  )
}
