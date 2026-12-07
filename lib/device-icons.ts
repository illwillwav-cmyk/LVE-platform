// The device icon set, lifted verbatim from docs/superpowers/research/look/lve-device-icons.html (LVE_DEVICE_ICONS): 24 x 24,
// stroke only (currentColor, 1.9 stroke, round caps and joins). Takeoff and job Plans both draw from it. Crew-safe.
// One change from the sheet: its reader styles 'card' and 'keypad' are the enum's 'reader_standard' and 'reader_keypad'.
import type { DeviceStyle, DeviceType } from './device-types'

export type DeviceIconDef = { key: string; label: string; group: string; type: DeviceType | null; style: DeviceStyle | null; svgInner: string }

export const LVE_DEVICE_ICONS: readonly DeviceIconDef[] = [
 // Cameras (type camera, style = key suffix)
 {key:'camera_dome',label:'Dome',group:'Cameras',type:'camera',style:'dome',
  svgInner:'<path d="M3 7h18"/><path d="M5 7v1.5a7 7 0 0 0 14 0V7"/><circle cx="12" cy="11" r="2.4"/>'},
 {key:'camera_bullet',label:'Bullet',group:'Cameras',type:'camera',style:'bullet',
  svgInner:'<path d="M2.5 7.4l16-4.3"/><path d="M3.5 9.8l14.5-3.9 1.9 7-14.5 3.9z"/><path d="M11.5 14.8l1 3.7"/><path d="M8.5 19.5h8"/>'},
 {key:'camera_turret',label:'Turret',group:'Cameras',type:'camera',style:'turret',
  svgInner:'<path d="M8.5 3h7v3.2h-7z"/><circle cx="12" cy="13.8" r="7"/><path d="M5.4 11.2c3.6 1.6 9.6 1.6 13.2 0"/><circle cx="13.2" cy="15.6" r="2.3"/>'},
 {key:'camera_ptz',label:'PTZ',group:'Cameras',type:'camera',style:'ptz',
  svgInner:'<path d="M12 2.5V5"/><path d="M7.5 5h9"/><path d="M8 5v2.5a4 4 0 0 0 8 0V5"/><path d="M4 15q8 6.5 16 0"/><path d="M4 15l.9 2.85M4 15l3 .1M20 15l-.9 2.85M20 15l-3 .1"/>'},
 {key:'camera_fisheye',label:'Fisheye 360',group:'Cameras',type:'camera',style:'fisheye',
  svgInner:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.2"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/>'},
 {key:'camera_multisensor',label:'Multi-sensor',group:'Cameras',type:'camera',style:'multisensor',
  svgInner:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="7.4" r="1.9"/><circle cx="16.6" cy="12" r="1.9"/><circle cx="12" cy="16.6" r="1.9"/><circle cx="7.4" cy="12" r="1.9"/>'},
 {key:'camera_lpr',label:'LPR',group:'Cameras',type:'camera',style:'lpr',
  svgInner:'<path d="M4 3.5h9v5H4z"/><path d="M13 5l3.5-1.3v6.6L13 9"/><rect x="3" y="12.5" width="18" height="8" rx="1.6"/><path d="M6.5 16.5h3M11.5 16.5h6"/>'},
 {key:'camera_box',label:'Box',group:'Cameras',type:'camera',style:'box',
  svgInner:'<path d="M8.5 9V5.5M5.5 5.5h6"/><rect x="2.5" y="9" width="11" height="8.5" rx="1.2"/><path d="M13.5 11h3v4.5h-3"/><path d="M16.5 10l4-1.3v9.1l-4-1.3z"/>'},
 // Access control
 {key:'card_reader',label:'Card reader',group:'Access control',type:'card_reader',style:'reader_standard',
  svgInner:'<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M10 10.3a2 2 0 0 1 0 3.4"/><path d="M11.5 8.5a4.3 4.3 0 0 1 0 7"/><path d="M12.9 6.7a6.4 6.4 0 0 1 0 10.6"/>'},
 {key:'card_reader_keypad',label:'Reader with keypad',group:'Access control',type:'card_reader',style:'reader_keypad',
  svgInner:'<rect x="5.5" y="2.5" width="13" height="19" rx="2.5"/><path d="M10.2 7.2a2.5 2.5 0 0 1 3.6 0"/><path d="M8.6 5.5a5 5 0 0 1 6.8 0"/><g fill="currentColor" stroke="none"><circle cx="9" cy="11.6" r="1.05"/><circle cx="12" cy="11.6" r="1.05"/><circle cx="15" cy="11.6" r="1.05"/><circle cx="9" cy="14.8" r="1.05"/><circle cx="12" cy="14.8" r="1.05"/><circle cx="15" cy="14.8" r="1.05"/><circle cx="9" cy="18" r="1.05"/><circle cx="12" cy="18" r="1.05"/><circle cx="15" cy="18" r="1.05"/></g>'},
 {key:'access_controller',label:'Access controller / panel',group:'Access control',type:'access_controller',style:null,
  svgInner:'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 18V8.5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1V18"/><path d="M7 18h10"/><circle cx="13.3" cy="13" r=".9" fill="currentColor"/>'},
 {key:'rex',label:'REX (request to exit)',group:'Access control',type:'rex',style:null,
  svgInner:'<path d="M12.5 8V3.5h-8v17h8V16"/><path d="M8 12h13"/><path d="M17.5 8.5L21 12l-3.5 3.5"/>'},
 {key:'door_contact',label:'Door contact',group:'Access control',type:'door_contact',style:null,
  svgInner:'<rect x="2.5" y="7" width="8" height="8.5" rx="1.2"/><path d="M5 15.5v4M8 15.5v4"/><rect x="13.5" y="7" width="8" height="8.5" rx="1.2"/>'},
 {key:'maglock',label:'Maglock',group:'Access control',type:'maglock',style:null,
  svgInner:'<rect x="2.5" y="4" width="19" height="6" rx="1"/><rect x="5" y="12.5" width="14" height="3.5" rx=".8"/><path d="M7 16v4.5M17 16v4.5"/>'},
 {key:'electric_strike',label:'Electric strike',group:'Access control',type:'electric_strike',style:null,
  svgInner:'<path d="M10 2.5h6.5A1.5 1.5 0 0 1 18 4v16a1.5 1.5 0 0 1-1.5 1.5H10A1.5 1.5 0 0 1 8.5 20v-5H12V9H8.5V4A1.5 1.5 0 0 1 10 2.5z"/><circle cx="14" cy="5.5" r=".9"/><circle cx="14" cy="18.5" r=".9"/>'},
 {key:'lock_power_supply',label:'Lock power supply',group:'Access control',type:'lock_power_supply',style:null,
  svgInner:'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M13.4 6.5L9 12.6h6l-4.4 5.9"/>'},
 // Intercom
 {key:'intercom',label:'Door / gate station',group:'Intercom',type:'intercom',style:null,
  svgInner:'<rect x="6" y="2.5" width="12" height="19" rx="2"/><circle cx="12" cy="6.4" r="1.6"/><path d="M9.5 10.5h5M9.5 13h5"/><circle cx="12" cy="17.4" r="1.8"/>'},
 {key:'gate_operator',label:'Gate operator',group:'Intercom',type:'gate_operator',style:null,
  svgInner:'<rect x="9.5" y="6" width="12" height="12" rx=".5"/><path d="M9.5 18L21.5 6"/><rect x="2.5" y="10" width="4.5" height="10" rx="1"/><path d="M7 13h2.5"/>'},
 // Intrusion
 {key:'intrusion_panel',label:'Intrusion panel',group:'Intrusion',type:'intrusion_panel',style:null,
  svgInner:'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M12 6.5l5 2v3.6c0 2.9-2.2 4.8-5 5.9-2.8-1.1-5-3-5-5.9V8.5z"/>'},
 {key:'keypad',label:'Keypad',group:'Intrusion',type:'keypad',style:null,
  svgInner:'<rect x="2.5" y="4" width="19" height="16" rx="2"/><rect x="5.5" y="7" width="13" height="3.5" rx=".6"/><g fill="currentColor" stroke="none"><circle cx="7" cy="14" r="1.05"/><circle cx="10.3" cy="14" r="1.05"/><circle cx="13.7" cy="14" r="1.05"/><circle cx="17" cy="14" r="1.05"/><circle cx="7" cy="17" r="1.05"/><circle cx="10.3" cy="17" r="1.05"/><circle cx="13.7" cy="17" r="1.05"/><circle cx="17" cy="17" r="1.05"/></g>'},
 {key:'motion_pir',label:'Motion (PIR)',group:'Intrusion',type:'motion_pir',style:null,
  svgInner:'<path d="M6.5 3.5h11v3a5.5 5.5 0 0 1-11 0z"/><path d="M8.6 14.6L5.5 20.5M12 15.4v5.6M15.4 14.6l3.1 5.9"/>'},
 {key:'glass_break',label:'Glass break',group:'Intrusion',type:'glass_break',style:null,
  svgInner:'<rect x="3" y="3" width="18" height="18" rx="1.5"/><path d="M14 10L8.5 7M14 10l3.5-3.2M14 10l-1.5 3.5-3 1.6L8 18.5M14 10l3.5 1.6.8 3.6"/>'},
 {key:'siren',label:'Siren / strobe',group:'Intrusion',type:'siren',style:null,
  svgInner:'<path d="M5 16.5h14V20H5z"/><path d="M7.5 16.5V13a4.5 4.5 0 0 1 9 0v3.5"/><path d="M12 3v2.2M5.2 5.8l1.5 1.5M18.8 5.8l-1.5 1.5M2.8 12h2M19.2 12h2"/>'},
 // Network / cabling
 {key:'data_drop',label:'Data drop',group:'Network / cabling',type:'data_drop',style:null,
  svgInner:'<rect x="5.5" y="2.5" width="13" height="19" rx="2"/><path d="M9 6h6v3.6h-1.6v1.3h-2.8V9.6H9z"/><path d="M9 13.2h6v3.6h-1.6v1.3h-2.8v-1.3H9z"/>'},
 {key:'wap',label:'Wireless AP',group:'Network / cabling',type:'wap',style:null,
  svgInner:'<path d="M4.6 6.6a10.5 10.5 0 0 1 14.8 0"/><path d="M7.1 9.1a7 7 0 0 1 9.8 0"/><path d="M9.4 11.4a3.6 3.6 0 0 1 5.2 0"/><circle cx="12" cy="14" r="1.1" fill="currentColor"/><rect x="4.5" y="17.2" width="15" height="3.6" rx="1.8"/>'},
 {key:'poe_switch',label:'PoE switch',group:'Network / cabling',type:'poe_switch',style:null,
  svgInner:'<rect x="2" y="6.5" width="20" height="11" rx="1.5"/><path d="M5 10.5h3v3H5zM10 10.5h3v3h-3z"/><path d="M18.6 8.5L16 12.4h3.2l-2.4 3.4"/>'},
 {key:'patch_panel',label:'Patch panel',group:'Network / cabling',type:'patch_panel',style:null,
  svgInner:'<rect x="1.5" y="8" width="21" height="8" rx="1"/><circle cx="3.9" cy="12" r=".8"/><circle cx="20.1" cy="12" r=".8"/><path d="M7 10.6v2.8M9.5 10.6v2.8M12 10.6v2.8M14.5 10.6v2.8M17 10.6v2.8"/>'},
 {key:'nvr',label:'NVR / recorder',group:'Network / cabling',type:'nvr',style:null,
  svgInner:'<rect x="2.5" y="5.5" width="19" height="11" rx="1.5"/><path d="M6 16.5v2.5M18 16.5v2.5"/><circle cx="6.6" cy="11" r="1.7" fill="currentColor"/><path d="M10.5 9h7.5M10.5 13h7.5"/>'},
 {key:'ups',label:'UPS',group:'Network / cabling',type:'ups',style:null,
  svgInner:'<rect x="2.5" y="7" width="17" height="10" rx="1.5"/><path d="M19.5 10.3h2v3.4h-2"/><path d="M12 8.8L9.2 12.4h3.6l-2.8 3.4"/>'},
 {key:'media_converter',label:'Media converter',group:'Network / cabling',type:'media_converter',style:null,
  svgInner:'<rect x="6" y="6.5" width="12" height="11" rx="1.5"/><path d="M3.2 12H6M18 12h4"/><circle cx="2.6" cy="12" r="1" fill="currentColor"/><path d="M9 12h6M10.6 10.4L9 12l1.6 1.6M13.4 10.4L15 12l-1.6 1.6"/>'},
 {key:'enclosure',label:'Enclosure',group:'Network / cabling',type:'enclosure',style:null,
  svgInner:'<rect x="4" y="2.5" width="16" height="19" rx="1.5"/><path d="M4 6.5H2.5M4 17.5H2.5"/><path d="M16.5 10v4"/><path d="M7.5 21.5v-2.5h5v2.5" stroke-width="1.5"/>'},
 // AV
 {key:'speaker',label:'Speaker',group:'AV',type:'speaker',style:null,
  svgInner:'<path d="M3.5 9.5H7l5-4v13l-5-4H3.5z"/><path d="M15.5 9a4 4 0 0 1 0 6"/><path d="M18 6.5a7.6 7.6 0 0 1 0 11"/>'},
 {key:'display',label:'Display',group:'AV',type:'display',style:null,
  svgInner:'<rect x="2.5" y="4" width="19" height="12.5" rx="1.5"/><path d="M12 16.5V20M8 20h8"/>'},
 {key:'amplifier',label:'Amplifier',group:'AV',type:'amplifier',style:null,
  svgInner:'<rect x="2" y="6.5" width="20" height="11" rx="1.5"/><circle cx="8" cy="12" r="2.8"/><path d="M8 12V9.2"/><circle cx="16" cy="12" r="2.8"/><path d="M16 12l2-2"/>'},
 // Other
 {key:'generic',label:'Generic device',group:'Other',type:'other',style:null,
  svgInner:'<rect x="6" y="6" width="12" height="12" rx="2"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><path d="M9.5 3v3M14.5 3v3M9.5 18v3M14.5 18v3M3 9.5h3M3 14.5h3M18 9.5h3M18 14.5h3"/>'},
]

const GENERIC = LVE_DEVICE_ICONS.find((i) => i.key === 'generic')!

// Exact type and style, else the type's own icon (style null; for camera and card reader, which have none, their first:
// dome and standard reader), else generic (types without an icon of their own, and no type).
export function iconFor(type: DeviceType | null, style: DeviceStyle | null): DeviceIconDef {
  const ofType = LVE_DEVICE_ICONS.filter((i) => i.type === type)
  return (style && ofType.find((i) => i.style === style)) || ofType.find((i) => i.style === null) || ofType[0] || GENERIC
}
