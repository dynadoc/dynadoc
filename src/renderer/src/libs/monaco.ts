// The code editor, loaded when it is first shown: it is several megabytes.
//
// Its workers are declared here. Without them the checks and completions of
// each language run on the page itself, which stops while they work.

import { get } from 'svelte/store'
import { _$_resolvedTheme } from '../stores/theme.store'

export type Monaco = typeof import('monaco-editor')

export const MONACO_LIGHT = 'dynadoc-light'
export const MONACO_DARK = 'dynadoc-dark'

export const MONACO_FONT =
  '"IBM Plex Mono", ui-monospace, Menlo, "Cascadia Mono", Consolas, monospace'

let loading: Promise<Monaco> | null = null

const themeName = (theme: 'light' | 'dark'): string =>
  theme === 'dark' ? MONACO_DARK : MONACO_LIGHT

async function load(): Promise<Monaco> {
  ;(self as any).MonacoEnvironment ??= {
    async getWorker(_id: string, label: string): Promise<Worker> {
      switch (label) {
        case 'json':
          return new (await import('monaco-editor/language/json/json.worker?worker')).default()
        case 'css':
        case 'scss':
        case 'less':
          return new (await import('monaco-editor/language/css/css.worker?worker')).default()
        case 'html':
        case 'handlebars':
        case 'razor':
          return new (await import('monaco-editor/language/html/html.worker?worker')).default()
        case 'typescript':
        case 'javascript':
          return new (await import('monaco-editor/language/typescript/ts.worker?worker')).default()
        default:
          return new (await import('monaco-editor/editor/editor.worker?worker')).default()
      }
    }
  }
  const monaco = await import('monaco-editor')
  monaco.editor.defineTheme(MONACO_LIGHT, {
    base: 'vs',
    inherit: true,
    rules: [],
    colors: {
      'editor.background': '#ffffff',
      'editorGutter.background': '#ffffff',
      'editorLineNumber.activeForeground': '#046377',
      'editorCursor.foreground': '#046377',
      'editor.selectionBackground': '#00beac40',
      focusBorder: '#00beac'
    }
  })
  monaco.editor.defineTheme(MONACO_DARK, {
    base: 'vs-dark',
    inherit: true,
    rules: [],
    colors: {
      'editor.background': '#252528',
      'editorGutter.background': '#252528',
      'editorLineNumber.activeForeground': '#1ed6c2',
      'editorCursor.foreground': '#1ed6c2',
      'editor.selectionBackground': '#1ed6c240',
      'editorWidget.background': '#2e2e33',
      focusBorder: '#1ed6c2'
    }
  })
  // Enter in a list starts the next item, as it does in the document.
  const next = (beforeText: RegExp, appendText: string): object => ({
    beforeText,
    action: { indentAction: monaco.languages.IndentAction.None, appendText }
  })
  monaco.languages.setLanguageConfiguration('markdown', {
    onEnterRules: [
      next(/^\s*[-*+] \[[ xX]\] \S.*$/, '- [ ] '),
      next(/^\s*[-*+] (?!\[[ xX]\]).*\S.*$/, '- '),
      next(/^\s*\d{1,9}\. .*\S.*$/, '1. '),
      next(/^\s*> .*\S.*$/, '> ')
    ]
  })
  monaco.editor.setTheme(themeName(get(_$_resolvedTheme)))
  // One theme serves every editor of the page, so it is followed once.
  _$_resolvedTheme.subscribe((theme) => monaco.editor.setTheme(themeName(theme)))
  return monaco
}

export function loadMonaco(): Promise<Monaco> {
  loading ??= load().catch((error) => {
    loading = null
    throw error
  })
  return loading
}
