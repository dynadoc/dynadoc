/** Compares the document with another version of it, from a file. */
import { get } from 'svelte/store'
import { _ } from 'svelte-i18n'
import toast from 'svelte-hot-french-toast'
import { DOMParser as PMDOMParser } from '@tiptap/pm/model'
import { closeHistory } from '@tiptap/pm/history'
import { DocumentModel } from '../models/Document'
import {
  REVIEW_DECISION,
  finalText,
  listChanges
} from '../extensions/tiptap/CustomReviewExtension/changes'
import { compareDocs, nameChanges } from '../extensions/tiptap/CustomReviewExtension/compareDocs'
import { prepareHtmlForEditor } from '../extensions/tiptap/CustomHtmlCommentExtension/CustomHtmlCommentExtension'
import { prepareStyleHtmlForEditor } from '../extensions/tiptap/CustomHtmlStyleExtension/CustomHtmlStyleExtension'
import { nodeApi } from '../utils/shims/node'
import EditorHelpers from '../utils/EditorHelpers'
import { openReview, reviewedEditor, setMarkup } from './review'

const t = (key: string, values?: Record<string, string | number>): string =>
  get(_)(key, values ? { values } : undefined)

const EXTENSIONS = ['xddoc', 'sddoc', 'docx', 'odt', 'html']

/** The differences come into this document as tracked changes: undo takes them all back. */
export async function compareWithFile(): Promise<boolean> {
  const editor = reviewedEditor()
  if (!editor?.isEditable) return false
  const path = (await window.api.openDialogFile([
    { name: t('Text documents'), extensions: EXTENSIONS }
  ])) as unknown as string | null
  if (!path) return false

  const name = nodeApi.path.basename(String(path)).replace(/\.\w+$/, '')
  const busy = toast.loading(t('Comparing with {name}…', { name }), { position: 'bottom-center' })
  try {
    const model = await DocumentModel.loadFrom(String(path), null, DocumentModel.OpenMode.READ)
    const html = await model?.getMainFileContent()
    if (!html || editor.isDestroyed) throw new Error('This file has no text')
    const page = document.implementation.createHTMLDocument()
    page.body.innerHTML = EditorHelpers.sanitizeHtml(
      prepareStyleHtmlForEditor(prepareHtmlForEditor(html))
    )
    const { doc, schema, tr } = editor.state
    const version = PMDOMParser.fromSchema(schema).parse(page.body)
    // Its own changes are taken as accepted: only its final text counts.
    const other = finalText(version)
    const info = { id: '', author: name, at: Date.now() }
    const next = schema.nodeFromJSON(
      nameChanges(compareDocs(doc, other, info).toJSON(), () => crypto.randomUUID())
    )
    const count = listChanges(next).length - listChanges(doc).length
    if (count <= 0) {
      toast.success(t('Both versions are the same.'), { id: busy, position: 'bottom-center' })
      return true
    }
    editor.view.dispatch(
      closeHistory(tr.replaceWith(0, doc.content.size, next.content))
        .setMeta(REVIEW_DECISION, 'compare')
        .setMeta('bypassWarning', true)
    )
    setMarkup('all')
    openReview('changes')
    toast.success(t('{count} differences with {name}', { count, name }), {
      id: busy,
      position: 'bottom-center'
    })
    return true
  } catch (error) {
    console.error('The comparison failed', error)
    toast.error(t('{name} could not be compared.', { name }), {
      id: busy,
      position: 'bottom-center'
    })
    return false
  }
}
