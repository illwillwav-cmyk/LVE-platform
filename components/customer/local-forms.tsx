'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { customerKey, insertLocal, siteKey } from '@/lib/customers'
import type { Database } from '@/lib/database.types'
import { createClient } from '@/lib/supabase/client'

// Customers and sites not yet in Jobber. A plain insert naming no jobber_id gets 'local:<uuid>', which a Jobber sync never touches.
type Field<K extends string> = readonly [K, string]

function AddDialog<K extends string>({ trigger, title, fields, ready, save, onCreated, initial, submit = 'Create' }: {
  trigger: string; title: string; fields: readonly Field<K>[]
  initial?: Record<K, string>; submit?: string
  ready: (v: Record<K, string>) => boolean
  save: (id: string, v: Record<K, string>) => Promise<(readonly unknown[])[]>   // the query keys to refresh
  onCreated: (id: string) => void
}) {
  const uid = useId()
  const queryClient = useQueryClient()
  const blank = () => initial ?? Object.fromEntries(fields.map(([k]) => [k, ''])) as Record<K, string>
  const [open, setOpen] = useState(false)
  const [id, setId] = useState(() => crypto.randomUUID())   // one id per form, so Create after a timeout cannot add it twice
  const [v, setV] = useState(blank)
  const create = useMutation({
    mutationFn: () => save(id, v),
    onSuccess: async (keys) => {
      await Promise.all(keys.map((k) => queryClient.invalidateQueries({ queryKey: k })))
      setOpen(false); setV(blank()); setId(crypto.randomUUID())
      onCreated(id)
    },
  })
  return (
    <>
      <Button size="sm" variant={initial ? 'outline' : 'default'} onClick={() => { setV(blank()); setOpen(true) }}>{trigger}</Button>
      <Dialog open={open} onOpenChange={(o) => !create.isPending && setOpen(o)}>
        <DialogContent className="text-base sm:max-w-md">
          <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
          <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); create.mutate() }}>
            <fieldset disabled={create.isPending} className="flex min-w-0 flex-col gap-2">
              {fields.map(([k, label]) => (
                <div key={k} className="flex flex-col gap-1">
                  <label htmlFor={`${uid}${k}`} className="font-medium">{label}</label>
                  <Input id={`${uid}${k}`} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} className="h-11 text-base md:text-base" />
                </div>
              ))}
              <div className="flex gap-2">
                <Button type="submit" className="h-11 flex-1 text-base" disabled={!ready(v)}>{create.isPending ? 'Saving…' : submit}</Button>
                <Button type="button" variant="outline" className="h-11 px-4 text-base" onClick={() => setOpen(false)}>Cancel</Button>
              </div>
              {create.isError && <p role="alert" className="break-words text-destructive">{create.error.message}</p>}
            </fieldset>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}

const CUSTOMER_FIELDS = [['name', 'Name'], ['company_name', 'Company'], ['email', 'Email'], ['phone', 'Phone']] as const
export function AddCustomerDialog({ onCreated }: { onCreated: (id: string) => void }) {
  return (
    <AddDialog trigger="Add customer" title="Add a customer not in Jobber" fields={CUSTOMER_FIELDS} onCreated={onCreated}
      ready={(v) => !!(v.name.trim() || v.company_name.trim())}
      save={async (id, v) => {
        await insertLocal(createClient(), 'customers', { id, name: v.name.trim(), company_name: v.company_name.trim(),
          email: v.email.trim(), phone: v.phone.trim() })
        return [['customers'], ['customers-area']]
      }} />
  )
}

const SITE_FIELDS = [['street1', 'Street'], ['street2', 'Unit/suite'], ['city', 'City'], ['province', 'State/province'], ['postal_code', 'Postal code']] as const
export function AddSiteDialog({ customerId, onCreated }: { customerId: string; onCreated: (id: string) => void }) {
  return (
    <AddDialog trigger="Add site" title="Add a site not in Jobber" fields={SITE_FIELDS} onCreated={onCreated}
      ready={(v) => !!v.street1.trim()}
      save={async (id, v) => {
        await insertLocal(createClient(), 'properties', { id, customer_id: customerId, street1: v.street1.trim(),
          street2: v.street2.trim(), city: v.city.trim(), province: v.province.trim(), postal_code: v.postal_code.trim() })
        return [['customers'], ['customers-area'], customerKey(customerId)]
      }} />
  )
}

type CustomerRow = Database['public']['Tables']['customers']['Row']
type SiteRow = Database['public']['Tables']['properties']['Row']
const pick = <K extends string>(fields: readonly Field<K>[], row: Record<K, unknown>) =>
  Object.fromEntries(fields.map(([k]) => [k, String(row[k] ?? '')])) as Record<K, string>
const trimAll = <K extends string>(v: Record<K, string>) =>
  Object.fromEntries(Object.entries(v).map(([k, x]) => [k, (x as string).trim()])) as Record<K, string>

// Only rows added here ('local:'); a Jobber row is edited in Jobber.
export function EditCustomerDialog({ customer }: { customer: CustomerRow }) {
  return (
    <span className="flex gap-2">
      <AddDialog trigger="Edit" title="Edit customer" submit="Save" fields={CUSTOMER_FIELDS} initial={pick(CUSTOMER_FIELDS, customer)} onCreated={() => {}}
        ready={(v) => !!(v.name.trim() || v.company_name.trim())}
        save={async (_, v) => {
          const { error } = await createClient().from('customers').update(trimAll(v)).eq('id', customer.id)
          if (error) throw error
          return [['customers'], ['customers-area'], customerKey(customer.id)]
        }} />
      <ArchiveButton table="customers" id={customer.id} archived={customer.is_archived} keys={[['customers'], ['customers-area'], customerKey(customer.id)]} />
    </span>
  )
}

export function EditSiteDialog({ site }: { site: SiteRow }) {
  return (
    <span className="flex gap-2">
      <AddDialog trigger="Edit" title="Edit site" submit="Save" fields={SITE_FIELDS} initial={pick(SITE_FIELDS, site)} onCreated={() => {}}
        ready={(v) => !!v.street1.trim()}
        save={async (_, v) => {
          const { error } = await createClient().from('properties').update(trimAll(v)).eq('id', site.id)
          if (error) throw error
          return [['customers'], ['customers-area'], customerKey(site.customer_id), siteKey(site.id)]
        }} />
      <ArchiveButton table="properties" id={site.id} archived={site.is_archived} keys={[['customers'], ['customers-area'], customerKey(site.customer_id), siteKey(site.id)]} />
    </span>
  )
}

function ArchiveButton({ table, id, archived, keys }: { table: 'customers' | 'properties'; id: string; archived: boolean; keys: (readonly unknown[])[] }) {
  const queryClient = useQueryClient()
  const toggle = useMutation({
    mutationFn: async () => {
      const { error } = await createClient().from(table).update({ is_archived: !archived }).eq('id', id)
      if (error) throw error
    },
    onSuccess: () => Promise.all(keys.map((k) => queryClient.invalidateQueries({ queryKey: k }))),
  })
  return (
    <Button size="sm" variant="outline" disabled={toggle.isPending} onClick={() => toggle.mutate()}>
      {archived ? 'Restore' : 'Archive'}
    </Button>
  )
}
