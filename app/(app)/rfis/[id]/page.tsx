'use client'

import { use } from 'react'
import { RfiEditor } from '@/components/rfi/rfi-editor'

export default function RfiPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ readonly?: string }> }) {
  const { id } = use(params)
  const { readonly } = use(searchParams)
  return <RfiEditor id={id} locked={readonly === '1'} />
}
