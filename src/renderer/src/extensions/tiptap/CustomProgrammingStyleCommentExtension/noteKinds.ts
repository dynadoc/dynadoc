export type NoteKind = 'hidden' | 'note' | 'todo' | 'fixme'

export const NOTE_KINDS: { id: NoteKind; label: string; icon: string }[] = [
  { id: 'hidden', label: 'Hidden text', icon: 'ph-eye-slash' },
  { id: 'note', label: 'Note', icon: 'ph-note' },
  { id: 'todo', label: 'To do', icon: 'ph-check-square' },
  { id: 'fixme', label: 'To fix', icon: 'ph-warning' }
]
