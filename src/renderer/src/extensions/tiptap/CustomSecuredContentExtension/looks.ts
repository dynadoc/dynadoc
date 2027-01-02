import type { ShieldMethod } from './securedContent'

/** How a protected text looks on the page. */
export const LOOKS: { id: ShieldMethod; label: string; icon: string }[] = [
  { id: 'lock', label: 'Lock', icon: 'ph-lock-simple' },
  { id: 'blur', label: 'Blur', icon: 'ph-drop-half' },
  { id: 'hidden', label: 'Black out', icon: 'ph-rectangle' }
]
