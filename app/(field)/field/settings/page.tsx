'use client'

import { CheckRulesEditor } from '@/components/settings/check-rules'
import { HouseStandardsEditor } from '@/components/settings/house-standards'

// The supervisor's settings: the nine house standards and the check rules, each with history, never labour rates.
export default function FieldSettingsPage() {
  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-xl font-semibold">Settings</h1>
      <section aria-labelledby="house-standards" className="flex flex-col gap-3">
        <h2 id="house-standards" className="text-lg font-medium">House standards</h2>
        <HouseStandardsEditor office={false} />
      </section>
      <section aria-labelledby="checks" className="mt-6 flex flex-col gap-3">
        <h2 id="checks" className="text-lg font-medium">Checks</h2>
        <CheckRulesEditor />
      </section>
    </div>
  )
}
