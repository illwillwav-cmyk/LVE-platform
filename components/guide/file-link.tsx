// Crew-safe: an attachment on a guide: its name, type and size, opening the signed link in a new tab.
import type { GuideFile } from '@/lib/guides'

const size = (bytes: number) => (bytes < 1048576 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1048576).toFixed(1)} MB`)
const type = (f: GuideFile) => (f.mime_type === 'application/pdf' ? 'PDF' : f.mime_type?.startsWith('video/') ? 'Video' : 'File')

export function FileLink({ file }: { file: GuideFile }) {
  const what = `${type(file)} · ${size(file.size_bytes)}`
  if (!file.url) return <span className="flex min-h-11 items-center break-all text-muted-foreground">{file.file_name} (not available)</span>
  return (
    <a href={file.url} target="_blank" rel="noreferrer noopener" className="flex min-h-11 flex-wrap items-center gap-x-2 break-all">
      <span className="underline">{file.file_name}</span>
      <span className="text-muted-foreground">{what}</span>
    </a>
  )
}
