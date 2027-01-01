/**
 * Cut, copy and paste of the objects of a slide or a design. They travel in the
 * clipboard as text with the objects in an attribute: another canvas of dynadoc
 * gets the objects, and any other program the words.
 */
import * as Y from 'yjs'
import { v4 as uuidv4 } from 'uuid'
import type { Editor } from '@tiptap/core'
import type { Shape } from '../utils/canvas.types'
import type { CanvasCommands } from './canvasCommands.types'
import {
  isPicture,
  type ClipboardContent,
  type PasteMode
} from '../services/clipboard/clipboardData'
import { keepPicture } from '../services/clipboard/pictures'

const ATTRIBUTE = 'data-dynadoc-objects'
/** A pasted object is a little beside the one it was copied from. */
const STEP = 20

interface CopiedObjects {
  shapes: Shape[]
  /** Their texts: the state of a Yjs document. */
  texts: string
}

const escaped = (text: string): string =>
  text.replace(/[&<>"]/g, (letter) => `&#${letter.charCodeAt(0)};`)

function wordsOf(node: Y.XmlFragment | Y.XmlText | Y.XmlElement | Y.XmlHook): string {
  if (node instanceof Y.XmlText)
    return node
      .toDelta()
      .map(({ insert }) => insert)
      .join('')
  const inside = (node as Y.XmlFragment).toArray().map((child) => wordsOf(child as Y.XmlText))
  const isLine = (node as Y.XmlFragment).toArray().some((child) => child instanceof Y.XmlText)
  return inside.join(isLine ? '' : '\n')
}

export function canvasClipboard(
  shapes: Y.Map<Shape>,
  texts: Y.Map<Y.XmlFragment>,
  commands: Pick<
    CanvasCommands,
    'getSelectedShapes' | 'selectMany' | 'deleteSelected' | 'addImage'
  > & { addText: (props?: Partial<Shape>) => void }
): {
  copyObjects: () => ClipboardContent | null
  cutObjects: () => ClipboardContent | null
  pasteObjects: (content: ClipboardContent, mode?: PasteMode) => boolean
} {
  let pastes = 0

  function copyObjects(): ClipboardContent | null {
    const selected = [...commands.getSelectedShapes()].sort((a, b) => (a.z ?? 0) - (b.z ?? 0))
    if (!selected.length) return null
    const words = new Y.Doc()
    const copies = words.getMap<Y.XmlFragment>('texts')
    const lines: string[] = []
    for (const { id } of selected) {
      const text = texts.get(id)
      if (!(text instanceof Y.XmlFragment)) continue
      copies.set(id, text.clone())
      const line = wordsOf(text).trim()
      if (line) lines.push(line)
    }
    const objects: CopiedObjects = {
      shapes: selected.map((shape) => ({ ...shape })),
      texts: Buffer.from(Y.encodeStateAsUpdate(words)).toString('base64')
    }
    words.destroy()
    pastes = 0
    const text = lines.join('\n')
    const paragraphs = text
      .split('\n')
      .map((line) => `<p>${escaped(line)}</p>`)
      .join('')
    return {
      // A program that reads no HTML still sees that something was copied.
      text: text || selected.map(({ name }) => name).join('\n'),
      html: `<div ${ATTRIBUTE}="${escaped(JSON.stringify(objects))}">${paragraphs}</div>`
    }
  }

  function cutObjects(): ClipboardContent | null {
    const content = copyObjects()
    if (content) commands.deleteSelected()
    // What was cut goes back to its own place.
    pastes = -1
    return content
  }

  function pasteCopied({ shapes: copied, texts: words }: CopiedObjects): boolean {
    const source = new Y.Doc()
    Y.applyUpdate(source, Uint8Array.from(Buffer.from(words, 'base64')))
    const from = source.getMap<Y.XmlFragment>('texts')
    const offset = STEP * ++pastes
    const ids: string[] = []
    const paste = (): void => {
      let z = Math.max(-1, ...[...shapes.values()].map((shape) => shape.z ?? 0))
      for (const shape of copied) {
        const id = uuidv4()
        const text = from.get(shape.id)
        texts.set(id, text instanceof Y.XmlFragment ? text.clone() : new Y.XmlFragment())
        const x = (shape.x ?? 0) + offset
        const y = (shape.y ?? 0) + offset
        shapes.set(id, { ...shape, id, x, y, z: ++z, selected: false })
        ids.push(id)
      }
    }
    if (shapes.doc) shapes.doc.transact(paste)
    else paste()
    source.destroy()
    commands.selectMany(ids)
    return ids.length > 0
  }

  function pasteText(text: string): boolean {
    const before = new Set(shapes.keys())
    commands.addText({ content: { type: 'content', value: '', placeholder: '' } })
    const id = [...shapes.keys()].find((key) => !before.has(key))
    const fragment = id && texts.get(id)
    if (!id || !fragment) return false
    const lines = text.replace(/\r/g, '').replace(/\n+$/, '').split('\n')
    fragment.delete(0, fragment.length)
    fragment.insert(
      0,
      lines.map((line) => {
        const paragraph = new Y.XmlElement('paragraph')
        paragraph.insert(0, [new Y.XmlText(line)])
        return paragraph
      })
    )
    commands.selectMany([id])
    return true
  }

  function pasteObjects(content: ClipboardContent, mode: PasteMode = 'source'): boolean {
    const page = content.html && new DOMParser().parseFromString(content.html, 'text/html')
    const data = page && page.querySelector(`[${ATTRIBUTE}]`)?.getAttribute(ATTRIBUTE)
    if (data && mode !== 'text') {
      try {
        return pasteCopied(JSON.parse(data) as CopiedObjects)
      } catch (error) {
        console.warn('The copied objects cannot be read', error)
      }
    }
    if (isPicture(content) && content.files?.length && mode !== 'text') {
      for (const file of content.files) {
        void keepPicture(file)
          .then((path) => commands.addImage(path))
          .catch((error) => console.error('The picture was not pasted', error))
      }
      return true
    }
    const text = content.text || (page && page.body.innerText) || ''
    return text.trim() ? pasteText(text) : false
  }

  return { copyObjects, cutObjects, pasteObjects }
}

/**
 * Whether the keys are for the canvas: not when something is being typed in. The
 * text around a canvas keeps the focus when an object is clicked, and then has
 * the whole canvas selected, or nothing that can be written in.
 */
export function isForCanvas(container: HTMLElement | null | undefined, target: unknown): boolean {
  if (!container?.getClientRects().length || !(target instanceof Element)) return false
  if (target.closest('input, textarea, select')) return false
  const text = target.closest<HTMLElement>('[contenteditable="true"]')
  if (!text) return true
  if (!text.contains(container)) return false
  // The canvas itself has the focus.
  if (container.contains(target)) return true
  const editor = (text as HTMLElement & { editor?: Editor }).editor
  return !editor?.state.selection.$from.parent.isTextblock
}

/** The clipboard of an event, which only the event may read and write. */
const contentOf = (data: DataTransfer): ClipboardContent => ({
  text: data.getData('text/plain'),
  html: data.getData('text/html'),
  files: [...data.files].filter((file) => file.type.startsWith('image/'))
})

interface ListeningCanvas {
  commands: () => CanvasCommands | null | undefined
  isFree: (event: { target: unknown }) => boolean
}
const canvases = new Set<ListeningCanvas>()

/** The canvas that the buttons of the clipboard are for: it has the focus, or a selected object. */
export function canvasInFront(target: Element | null): CanvasCommands | null {
  for (const { commands, isFree } of canvases) {
    const canvas = commands()
    if (!canvas || !isFree({ target })) continue
    if (canvas.getSelectedIds().length || target !== document.body) return canvas
  }
  return null
}

/**
 * The keys of the clipboard for the canvas in front. `isFree` says whether they
 * are for it: not when something is being typed in.
 */
export function listenToClipboard(
  commands: () => CanvasCommands | null | undefined,
  isFree: (event: { target: unknown }) => boolean
): () => void {
  const canvas = { commands, isFree }
  canvases.add(canvas)
  const onCopy = (event: ClipboardEvent): void => {
    const canvas = commands()
    if (!canvas || !event.clipboardData || !isFree(event)) return
    const content = event.type === 'cut' ? canvas.cutObjects() : canvas.copyObjects()
    if (!content) return
    event.clipboardData.setData('text/html', content.html ?? '')
    event.clipboardData.setData('text/plain', content.text ?? '')
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  const onPaste = (event: ClipboardEvent): void => {
    const canvas = commands()
    if (!canvas || !event.clipboardData || !isFree(event)) return
    canvas.pasteObjects(contentOf(event.clipboardData))
    // Never into the text around the canvas: that would replace the slide.
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  window.addEventListener('copy', onCopy, true)
  window.addEventListener('cut', onCopy, true)
  window.addEventListener('paste', onPaste, true)
  return () => {
    canvases.delete(canvas)
    window.removeEventListener('copy', onCopy, true)
    window.removeEventListener('cut', onCopy, true)
    window.removeEventListener('paste', onPaste, true)
  }
}
