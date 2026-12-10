'use client'

// Office and supervisors: upload a meeting report's .actions.json and its PDF (together, either order; the PDF can follow).
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Upload } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { importReport, importSummary, pairUpload, parseActionsFile, pdfMismatch } from '@/lib/meetings'
import { createClient } from '@/lib/supabase/client'
import type { Base } from './shared'

export function UploadReport({ base }: { base: Base }) {
  const input = useRef<HTMLInputElement>(null)
  const [message, setMessage] = useState<string | null>(null)
  const router = useRouter()
  const queryClient = useQueryClient()
  const send = useMutation({
    mutationFn: async (files: File[]) => {
      const pair = pairUpload(files)
      if (pair.message || !pair.json) throw new Error(pair.message ?? 'Pick the report\'s .actions.json and PDF.')
      const parsed = parseActionsFile(await pair.json.text())
      if (!parsed.ok) throw new Error(parsed.message)
      const wrongPdf = pair.pdf && pdfMismatch(pair.pdf, parsed.payload)
      if (wrongPdf) throw new Error(wrongPdf)
      return importReport(createClient(), parsed.payload, pair.pdf)
    },
    onMutate: () => setMessage(null),
    onSuccess: (r) => {
      ;(r.pdfError ? toast.warning : toast.success)(importSummary(r), { duration: 10000 })
      void queryClient.invalidateQueries({ queryKey: ['meetings'] })
      void queryClient.invalidateQueries({ queryKey: ['action-items'] })
      router.push(`${base}/${r.report_id}`)
    },
    onError: (e: Error) => setMessage(e.message),
  })
  return (
    <div className="flex flex-col items-end gap-1">
      <input ref={input} type="file" accept=".json,.pdf,application/json,application/pdf" multiple hidden aria-label="Report files"
        onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) send.mutate(files) }} />
      <Button onClick={() => input.current?.click()} disabled={send.isPending} className="max-lg:min-h-11 pointer-coarse:min-h-11">
        <Upload className="mr-1.5 size-4" aria-hidden />{send.isPending ? 'Uploading…' : 'Upload report'}
      </Button>
      {message && <p role="alert" className="max-w-xs text-right text-sm text-status-block-ink max-sm:text-base">{message}</p>}
    </div>
  )
}
