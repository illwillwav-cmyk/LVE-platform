'use client'

import { useQueryClient } from '@tanstack/react-query'
import { PdfImport } from '@/components/takeoff/pdf-import'
import type { EstimateData } from '@/lib/estimate-data'
import { createClient } from '@/lib/supabase/client'
import { storeSheet } from '@/lib/takeoff/import'

// Takeoff's Add drawings: the shared importer, storing under the estimate and recording with add_sheet.
export function ImportDialog({ data, readOnly }: { data: EstimateData; readOnly: boolean }) {
  const queryClient = useQueryClient()
  const estimateId = data.estimate.id
  return (
    <PdfImport label="Add drawings" readOnly={readOnly} prefix={estimateId}
      imported={(file) => {
        const drawing = data.drawings.find((d) => d.file_name === file.name && d.size_bytes === file.size)
        return new Set(data.sheets.filter((s) => s.drawing_id === drawing?.id).map((s) => s.page_no))
      }}
      store={({ file, pageCount }, sheet, draw, o) =>
        storeSheet(createClient(), { estimateId, fileName: file.name, fileSize: file.size, pageCount }, sheet, draw, o)}
      onSheetDone={() => void queryClient.invalidateQueries({ queryKey: ['estimate', estimateId] })} />
  )
}
