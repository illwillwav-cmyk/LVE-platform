// Built-in RFI questions, choice presets and responsibility lines, plus helpers for the "used before" menus.
import type { RfiQuestion } from './rfi'

export const OTHER_CHOICE = 'Other: ______'

const YNN = ['Yes', 'No', 'Need to discuss']

export const COMMON_QUESTIONS: Omit<RfiQuestion, 'id'>[] = [
  { text: 'Please confirm the mounting height for the devices.', detail: 'We plan to mount devices at the height below unless you tell us otherwise.', kind: 'number', unit: 'in.', choices: [] },
  { text: 'Can your IT team provide network ports, a VLAN and IP addresses for the new devices?', detail: 'Each device needs a network port and an IP address. Please tell us the VLAN and addressing to use, or if ALV should assign them.', kind: 'one', choices: ['Yes, IT will provide them', 'ALV should assign them', 'Need to discuss'] },
  { text: 'Is 120V power available at each device location?', detail: 'Some devices need local power. If power is not there, an electrician (by others) will need to add it.', kind: 'one', choices: [...YNN] },
  { text: 'Who should answer calls from the intercom, and what happens after hours?', detail: 'Please tell us the person, extension or group to ring, and the after-hours handling.', kind: 'text', choices: [] },
  { text: 'How many days of camera video should be kept?', detail: 'Longer retention needs more recorder storage, which changes the price.', kind: 'number', unit: 'days', choices: [] },
  { text: 'What door hardware and lock type are on the doors?', detail: 'For example electric strike, maglock or electrified lever, and whether doors must stay free to exit.', kind: 'many', choices: ['Electric strike', 'Maglock', 'Electrified lever', 'Not sure'] },
  { text: 'What schedules should the doors follow?', detail: 'For example unlocked 7 AM to 5 PM on weekdays, locked on weekends and holidays.', kind: 'text', choices: [] },
  { text: 'Is internet available for cloud-managed devices?', detail: 'Cloud-managed devices need an internet connection through your network.', kind: 'one', choices: [...YNN] },
  { text: 'When would you like the work done, and what are the site access hours?', detail: "Please give preferred dates and any times we can't be on site.", kind: 'date', choices: [] },
]

export const CHOICE_PRESETS: { label: string; choices: string[] }[] = [
  { label: 'Yes / No / Need to discuss', choices: ['Yes', 'No', 'Need to discuss'] },
  { label: 'Approved / Not approved / Need to discuss', choices: ['Approved', 'Not approved', 'Need to discuss'] },
  { label: 'Customer / ALV / By others', choices: ['Customer', 'ALV', 'By others'] },
]

export function commonLines(customer: string): { who: string; what: string }[] {
  return [
    { who: `${customer} IT`, what: 'network ports, VLANs, IP addresses and firewall rules for the new devices.' },
    { who: 'Electrician (by others)', what: '120V power at each device location.' },
    { who: 'GC', what: 'conduit, core drilling and patching.' },
    { who: 'ALV', what: 'cabling, device install, programming and testing.' },
    { who: customer, what: 'site access and decisions on the open questions below.' },
  ]
}

export const withNewIds = (q: Omit<RfiQuestion, 'id'>): RfiQuestion => ({ ...q, choices: [...q.choices], id: crypto.randomUUID() })

// Items arrive most recent first; keep the first of each trimmed, case-insensitive key, at most max.
export function distinctRecent<T>(items: T[], key: (t: T) => string, max = 200): T[] {
  const seen = new Set<string>()
  const out: T[] = []
  for (const it of items) {
    const k = key(it).trim().toLowerCase()
    if (!k || seen.has(k)) continue
    seen.add(k)
    out.push(it)
    if (out.length >= max) break
  }
  return out
}
