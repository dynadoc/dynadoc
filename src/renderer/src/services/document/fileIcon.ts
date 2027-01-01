// The icon and the colour of a file, in the tabs and in the lists of files.

export type FileIcon = { icon: string; color: string }

const icon = (name: string, color: string): FileIcon => ({ icon: `ph-light ${name}`, color })
const tile = (name: string, kind: string): FileIcon => icon(name, `var(--brand-tile-${kind})`)

const PAGES: Record<string, FileIcon> = {
  text: tile('ph-file-text', 'document'),
  sheet: tile('ph-table', 'spreadsheet'),
  slide: tile('ph-presentation-chart', 'presentation'),
  design: tile('ph-paint-brush-broad', 'design'),
  form: tile('ph-textbox', 'form'),
  meeting: tile('ph-video-camera', 'meeting')
}

const KINDS: [string, FileIcon][] = [
  ['doc docx odt rtf html htm xddoc sddoc', PAGES.text],
  ['xls xlsx xlsm csv ods sheet', PAGES.sheet],
  ['ppt pptx odp slide', PAGES.slide],
  ['pdf', icon('ph-file-pdf', '#cf3a2f')],
  ['md markdown', icon('ph-markdown-logo', 'var(--accent-text)')],
  ['txt log', icon('ph-text-align-left', 'var(--accent-text)')],
  ['png jpg jpeg gif webp svg bmp ico avif', icon('ph-image', 'var(--accent-text)')],
  ['mp4 mov webm avi mkv', icon('ph-video', 'var(--accent-text)')],
  ['mp3 wav ogg m4a flac', icon('ph-music-notes', 'var(--accent-text)')],
  ['zip rar 7z gz tar', icon('ph-file-zip', 'var(--accent-text)')],
  [
    'js ts jsx tsx json css scss xml yaml yml py sql sh java c cpp cs go rs php rb pug svelte tex',
    icon('ph-code', 'var(--accent-text)')
  ]
]

const byExtension = new Map(
  KINDS.flatMap(([extensions, kind]) => extensions.split(' ').map((one) => [one, kind] as const))
)

export function fileIcon(extension?: string | null, contentType?: string | null): FileIcon {
  const own = (extension || '').toLowerCase().replace(/^\./, '')
  // Only a page has a kind of its own; `notes.md` in a spreadsheet stays a note.
  const isPage = !own || ['html', 'xddoc', 'sddoc'].includes(own)
  return (
    (isPage && contentType && PAGES[contentType]) ||
    byExtension.get(own) ||
    icon('ph-file', 'var(--accent-text)')
  )
}
