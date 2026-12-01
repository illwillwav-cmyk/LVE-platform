// Crew-safe and pure: imports nothing. The ?customer=&site= filter on the estimates, jobs and tasks screens.
export interface PlaceFilter { customerId: string | null; siteId: string | null }

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const id = (v: string | null) => (v && UUID.test(v) ? v : null)

// A value that is not a uuid is ignored.
export function parsePlaceFilter(params: URLSearchParams): PlaceFilter {
  return { customerId: id(params.get('customer')), siteId: id(params.get('site')) }
}

// The inverse; '' when both are null.
export function placeFilterParams(f: PlaceFilter): string {
  return [f.customerId && `customer=${f.customerId}`, f.siteId && `site=${f.siteId}`].filter(Boolean).join('&')
}

export function matchesPlace(row: { customer_id: string | null; property_id: string | null }, f: PlaceFilter): boolean {
  return (!f.customerId || row.customer_id === f.customerId) && (!f.siteId || row.property_id === f.siteId)
}
