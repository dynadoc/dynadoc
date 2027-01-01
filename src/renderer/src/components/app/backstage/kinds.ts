import type { DocumentKind } from '../../../services/file/recentDocuments'

/** The icon and the colours of each kind of document. */
export const KIND_LOOK: Record<DocumentKind, { icon: string; tile: string; tint: string }> = {
  document: look('file-text', 'document'),
  sheet: look('table', 'spreadsheet'),
  slide: look('presentation-chart', 'presentation'),
  design: look('paint-brush-broad', 'design'),
  pdf: look('file-pdf', 'presentation'),
  image: look('image', 'design'),
  web: look('file-html', 'form'),
  secured: look('shield-check', 'meeting'),
  other: look('file', 'document')
}

function look(icon: string, brand: string): { icon: string; tile: string; tint: string } {
  return { icon, tile: `var(--brand-tile-${brand})`, tint: `var(--brand-tint-${brand})` }
}

export function formatBytes(bytes: number, locale?: string): string {
  const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte']
  let value = Math.max(0, bytes || 0)
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return new Intl.NumberFormat(locale || undefined, {
    style: 'unit',
    unit: units[unit],
    unitDisplay: unit ? 'short' : 'long',
    maximumFractionDigits: unit > 1 ? 1 : 0
  }).format(value)
}

export function formatDate(value: Date | string | null | undefined, locale?: string): string {
  const date = value ? new Date(value) : null
  if (!date || Number.isNaN(date.getTime())) return ''
  return date.toLocaleString(locale || undefined, { dateStyle: 'medium', timeStyle: 'short' })
}
