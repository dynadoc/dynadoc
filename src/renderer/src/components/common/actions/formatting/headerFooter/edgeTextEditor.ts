/** The small editor of a header, a footer or a text box, with the text tools of the page. */
import { Editor, Extension, type AnyExtension, type JSONContent } from '@tiptap/core'

/** What a header can have in its text. The rest needs the pages, or a place of its own. */
const EXTENSIONS = new Set([
  'doc',
  'text',
  'paragraph',
  'heading',
  'hardBreak',
  'textStyle',
  'textStyleKit',
  'underline',
  'code',
  'link',
  'highlight',
  'CustomFontSizeExtension',
  'textAlign',
  'spacing',
  'pageField'
])

const EMPTY: JSONContent = { type: 'doc', content: [{ type: 'paragraph' }] }

export function createTextEditor(
  main: Editor,
  element: HTMLElement,
  content: JSONContent | undefined,
  onChange: (content: JSONContent) => void
): Editor {
  /** The history is that of the document: a change here is a step there. */
  const history = Extension.create({
    name: 'documentHistory',
    addKeyboardShortcuts: () => ({
      'Mod-z': () => main.commands.undo() || true,
      'Mod-y': () => main.commands.redo() || true,
      'Mod-Shift-z': () => main.commands.redo() || true
    })
  })
  const seen = new Set<string>()
  const extensions = main.options.extensions
    .flatMap(function flat(extension: AnyExtension): AnyExtension[] {
      if (EXTENSIONS.has(extension.name)) return [extension]
      return extension.name === 'starterKit'
        ? main.extensionManager.extensions.filter(({ name }) => EXTENSIONS.has(name))
        : []
    })
    .filter(({ name }) => !seen.has(name) && seen.add(name))
  return new Editor({
    element,
    extensions: [...extensions, history],
    content: content ?? EMPTY,
    injectCSS: false,
    onUpdate: ({ editor }) => onChange(editor.getJSON())
  })
}

/** Puts the cursor at the end at once: the focus command waits a frame, and a letter is lost. */
export function startWriting(editor: Editor): void {
  if (editor.isDestroyed) return
  editor.commands.setTextSelection(editor.state.doc.content.size)
  editor.view.focus()
}

/** Shows a text that changed elsewhere: undo, or another person. The cursor stays. */
export function syncText(editor: Editor, content: JSONContent | undefined): void {
  const next = content ?? EMPTY
  if (JSON.stringify(editor.getJSON()) === JSON.stringify(next)) return
  const { from, to } = editor.state.selection
  editor.commands.setContent(next, { emitUpdate: false })
  const { size } = editor.state.doc.content
  editor.commands.setTextSelection({ from: Math.min(from, size), to: Math.min(to, size) })
}
