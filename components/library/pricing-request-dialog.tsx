'use client'

// Request new pricing: one email per vendor, opened in the mail app one after the other. Office only.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { companySettingsQuery, itemsQuery } from '@/lib/library'
import { needsCheck, priceAges, pricingRequestEmails } from '@/lib/price-age'
import { createClient } from '@/lib/supabase/client'
import { suppliersQuery } from '@/lib/suppliers'
import { allVendorPricesKey, everyVendorPriceQuery, markPricingRequested } from '@/lib/vendor-prices'

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

// Mount it only while open (`{open && …}`): the list is worked out once, and the request dates are reloaded on close,
// so the steps don't shift as each vendor is marked asked.
export function PricingRequestDialog({ supplierId, onClose }: { supplierId?: string; onClose: () => void }) {
  const queryClient = useQueryClient()
  const { data: items } = useQuery(itemsQuery)
  const { data: prices } = useQuery(everyVendorPriceQuery)
  const { data: suppliers } = useQuery(suppliersQuery)
  const { data: settings } = useQuery(companySettingsQuery)
  const [today] = useState(() => new Date())
  const [step, setStep] = useState(0)

  const plan = useMemo(() => {
    if (!items || !prices || !suppliers || !settings) return null
    const ages = priceAges(items, prices, settings.price_check_days, today)
    const toCheck = items.filter((i) => i.is_active && needsCheck(ages.get(i.id)!))
    const vendors = suppliers.filter((s) => !supplierId || s.id === supplierId)
    const emails = pricingRequestEmails(toCheck, prices, vendors, settings)
    const priced = new Set(prices.map((p) => p.item_id))
    return { emails, noVendor: supplierId ? 0 : toCheck.filter((i) => !priced.has(i.id)).length }
  }, [items, prices, suppliers, settings, supplierId, today])

  const mark = useMutation({
    mutationFn: ({ supplierId, itemIds }: { supplierId: string; itemIds: string[] }) =>
      markPricingRequested(createClient(), supplierId, itemIds),
    onError: () => toast.error('The email opened, but LVE could not record the request. It will remind you again.'),
  })

  // Saves still in flight when the dialog closes: the reload waits for them, or it reads the dates before they land.
  const marking = useRef<Promise<unknown>[]>([])
  function close() {
    Promise.allSettled(marking.current).then(() => queryClient.invalidateQueries({ queryKey: allVendorPricesKey }))
    onClose()
  }

  const current = plan?.emails[step]
  return (
    <Dialog open onOpenChange={(o) => !o && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Request new pricing</DialogTitle>
          <DialogDescription>
            {!plan ? 'Loading…'
              : plan.emails.length ? `One email per vendor (a long list is split over several), listing each item with an old price. It opens in your mail app.`
              : 'No vendor prices are old right now.'}
          </DialogDescription>
        </DialogHeader>
        {!!plan?.emails.length && (
          <ul className="flex flex-col divide-y rounded-md border text-sm">
            {plan.emails.map((e, i) => (
              <li key={`${e.supplierId} ${e.part}`} className="flex min-h-11 items-center justify-between gap-2 px-3 py-2">
                <span>{e.supplierName}{e.parts > 1 && ` (${e.part} of ${e.parts})`}: {plural(e.itemIds.length, 'item')}</span>
                {i < step && <span className="text-muted-foreground">Email opened</span>}
              </li>
            ))}
          </ul>
        )}
        {!!plan?.noVendor && (
          <p className="text-sm text-muted-foreground">
            {plural(plan.noVendor, 'item')} with an old cost {plan.noVendor === 1 ? 'has' : 'have'} no vendor price, so there is no one to ask. Update the cost on the item.
          </p>
        )}
        <DialogFooter>
          {current ? (
            <Button
              className="min-h-11"
              data-mailto={current.mailto}
              onClick={() => {
                window.location.href = current.mailto
                marking.current.push(mark.mutateAsync({ supplierId: current.supplierId, itemIds: current.itemIds }).catch(() => {}))   // onError says so
                setStep((s) => s + 1)
              }}
            >
              {step === 0 ? `Open email to ${current.supplierName}${current.parts > 1 ? ` (1 of ${current.parts})` : ''}`
                : current.part > 1 ? `Next email: ${current.supplierName} (${current.part} of ${current.parts})`
                : `Next vendor: ${current.supplierName}${current.parts > 1 ? ` (1 of ${current.parts})` : ''}`}
            </Button>
          ) : (
            <Button className="min-h-11" variant="outline" onClick={close}>Close</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
