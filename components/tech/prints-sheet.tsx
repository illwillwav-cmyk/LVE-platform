'use client'

import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { useQuery } from '@tanstack/react-query'
import { ExternalLink, FileText, Image as ImageIcon, X } from 'lucide-react'
import { useState } from 'react'
import { LoadError } from '@/components/load-error'
import { TechSheet } from '@/components/tech/ui/sheet'
import { Button } from '@/components/ui/button'
import type { JobFile } from '@/lib/job-files'
import { fetchSiteInfo, siteInfoKey, type SiteFile } from '@/lib/sites'
import { createClient } from '@/lib/supabase/client'

type Printable = { id: string; file_name: string; mime_type: string | null; url: string | null }

function isImage(f: Printable) {
  return Boolean(f.mime_type?.startsWith('image/') || /\.(png|jpe?g|webp|gif|heic)$/i.test(f.file_name))
}

function FileRow({ file, onOpenImage }: { file: Printable; onOpenImage: (f: Printable) => void }) {
  if (!file.url) {
    return (
      <li className="flex min-h-11 items-center gap-2 rounded-lg border px-3 py-2 text-base text-muted-foreground">
        <FileText className="size-5 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1 break-all">{file.file_name} (not available)</span>
      </li>
    )
  }
  if (isImage(file)) {
    return (
      <li>
        <button
          type="button"
          onClick={() => onOpenImage(file)}
          className="flex min-h-11 w-full items-center gap-2 rounded-lg border bg-card px-3 py-2 text-left text-base hover:bg-muted"
        >
          <ImageIcon className="size-5 shrink-0 text-primary" aria-hidden />
          <span className="min-w-0 flex-1 break-all font-medium">{file.file_name}</span>
        </button>
      </li>
    )
  }
  return (
    <li>
      <a
        href={file.url}
        target="_blank"
        rel="noreferrer"
        className="flex min-h-11 items-center gap-2 rounded-lg border bg-card px-3 py-2 text-base hover:bg-muted"
      >
        <FileText className="size-5 shrink-0 text-primary" aria-hidden />
        <span className="min-w-0 flex-1 break-all font-medium underline">{file.file_name}</span>
        <ExternalLink className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </a>
    </li>
  )
}

export function PrintsSheet({
  open,
  onOpenChange,
  jobPrints,
  propertyId,
  customerId,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  jobPrints: JobFile[]
  propertyId: string | null
  customerId: string | null
}) {
  const [viewer, setViewer] = useState<Printable | null>(null)
  const site = useQuery({
    queryKey: propertyId ? siteInfoKey(propertyId) : ['site-info', 'none'],
    queryFn: () => fetchSiteInfo(createClient(), propertyId!, ['crew'], customerId),
    enabled: open && Boolean(propertyId),
    staleTime: 5 * 60_000,
  })

  const siteFiles: SiteFile[] = site.data?.files ?? []
  const empty = jobPrints.length === 0 && siteFiles.length === 0 && !site.isLoading

  return (
    <TechSheet
      open={open}
      onOpenChange={(next) => {
        if (!next) setViewer(null)
        onOpenChange(next)
      }}
      title="Prints"
    >
        <div className="flex flex-col gap-5 text-base">
          {empty ? (
            <p className="text-muted-foreground">No prints on this job yet. The office adds them.</p>
          ) : (
            <>
              <section className="flex flex-col gap-2">
                <h3 className="text-base font-semibold">This job</h3>
                {jobPrints.length === 0 ? (
                  <p className="text-muted-foreground">No prints on this job yet. The office adds them.</p>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {jobPrints.map((f) => (
                      <FileRow key={f.id} file={f} onOpenImage={setViewer} />
                    ))}
                  </ul>
                )}
              </section>

              {propertyId && site.isError ? (
                <LoadError what="the site's files" onRetry={() => site.refetch()} />
              ) : null}

              {propertyId && siteFiles.length > 0 ? (
                <section className="flex flex-col gap-2">
                  <h3 className="text-base font-semibold">From this site</h3>
                  <ul className="flex flex-col gap-2">
                    {siteFiles.map((f) => (
                      <FileRow key={f.id} file={f} onOpenImage={setViewer} />
                    ))}
                  </ul>
                </section>
              ) : null}
            </>
          )}
        </div>

        {/* A dialog nested in the sheet: Escape and Close shut the image only, and the sheet stays. */}
        <DialogPrimitive.Root open={Boolean(viewer?.url)} onOpenChange={(o) => { if (!o) setViewer(null) }}>
          <DialogPrimitive.Portal>
            <DialogPrimitive.Popup className="fixed inset-0 z-[60] flex flex-col bg-black/95 text-white outline-none">
          <div className="flex items-center justify-between gap-2 px-4 py-3">
            <DialogPrimitive.Title className="truncate text-base font-medium">{viewer?.file_name}</DialogPrimitive.Title>
            <DialogPrimitive.Close
              render={<Button type="button" variant="ghost" className="h-11 min-w-11 text-white hover:bg-white/15 hover:text-white" aria-label="Close image" />}
            >
              <X className="size-5" aria-hidden />
            </DialogPrimitive.Close>
          </div>
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-2 touch-pinch-zoom">
            {/* eslint-disable-next-line @next/next/no-img-element -- full-screen signed print image */}
            {viewer?.url ? <img src={viewer.url} alt={viewer.file_name} className="max-h-full max-w-full object-contain" /> : null}
          </div>
            </DialogPrimitive.Popup>
          </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
    </TechSheet>
  )
}
