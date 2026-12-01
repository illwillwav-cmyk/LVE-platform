'use client'

// Crew-safe: quantities only.
import { useQuery } from '@tanstack/react-query'
import { fetchJobStockUsed, jobStockUsedKey } from '@/lib/inventory'
import { createClient } from '@/lib/supabase/client'

export function StockUsed({ jobId }: { jobId: string }) {
  const { data } = useQuery({ queryKey: jobStockUsedKey(jobId), queryFn: () => fetchJobStockUsed(createClient(), jobId) })
  if (!data?.length) return null
  return (
    <section className="flex flex-col gap-2 rounded-md border p-3" aria-label="Stock used on this job">
      <h2 className="text-sm font-semibold">Stock used on this job</h2>
      <div className="overflow-x-auto">
        <table className="w-full text-xs [&_td]:px-1.5 [&_th]:px-1.5">
          <thead>
            <tr className="border-b text-left text-muted-foreground">
              <th className="py-1">Item</th><th className="text-right">Qty</th><th>From</th><th>Who</th><th>When</th>
            </tr>
          </thead>
          <tbody>
            {data.map((r) => (
              <tr key={r.id} className="border-b last:border-b-0">
                <td className="py-1">{r.item?.name}</td>
                <td className="text-right tabular-nums">{Number(r.quantity)}</td>
                <td>{r.from?.name}</td>
                <td>{r.performed_by_name}</td>
                <td>{new Date(r.created_at).toLocaleDateString([], { month: 'short', day: 'numeric' })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
