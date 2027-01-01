// A document, a selection or a table as plain text formats.

import TurndownService from 'turndown'

/** The texts of a table, one for each place: a merged cell keeps the places it covers empty. */
function tableToTexts(table: HTMLTableElement): string[][] {
  const texts: string[][] = Array.from(table.rows, () => [])
  Array.from(table.rows).forEach((row, y) => {
    let x = 0
    for (const cell of Array.from(row.cells)) {
      while (texts[y][x] !== undefined) x++
      for (let down = 0; down < cell.rowSpan && y + down < texts.length; down++) {
        for (let right = 0; right < cell.colSpan; right++) texts[y + down][x + right] = ''
      }
      const lines = Array.from(cell.querySelectorAll('p, h1, h2, h3, h4, h5, h6'))
      texts[y][x] = (lines.length ? lines.map((line) => line.textContent) : [cell.textContent])
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim()
    }
  })
  const width = Math.max(0, ...texts.map((row) => row.length))
  return texts.map((row) => Array.from({ length: width }, (_, x) => row[x] ?? ''))
}

export function tableToMarkdown(table: HTMLTableElement): string {
  const texts = tableToTexts(table)
  const lines = texts.map(
    (row) => `| ${row.map((text) => text.replace(/[\\|]/g, '\\$&')).join(' | ')} |`
  )
  if (!lines.length) return ''
  const separator = `|${' --- |'.repeat(texts[0].length)}`
  return [lines[0], separator, ...lines.slice(1)].join('\n')
}

export function tableToCsv(table: HTMLTableElement): string {
  return tableToTexts(table)
    .map((row) =>
      row.map((text) => (/[",]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text)).join(',')
    )
    .join('\n')
}

/** Markdown has diagrams too: they are code there. */
function withDiagrams(html: string): string {
  if (!html.includes('<mermaid')) return html
  const { body } = new DOMParser().parseFromString(html, 'text/html')
  body.querySelectorAll('mermaid[code]').forEach((diagram) => {
    const code = body.ownerDocument.createElement('code')
    code.setAttribute('language', 'mermaid')
    code.textContent = (diagram.getAttribute('code') || '').trim()
    diagram.replaceWith(code)
  })
  return body.innerHTML
}

export function htmlToMarkdown(html: string): string {
  const service = new TurndownService({
    headingStyle: 'atx',
    bulletListMarker: '-',
    codeBlockStyle: 'fenced',
    emDelimiter: '*',
    hr: '---',
    // Blanks count in code.
    preformattedCode: true
  })
  service.addRule('table', {
    filter: 'table',
    replacement: (_content, node) => `\n\n${tableToMarkdown(node as HTMLTableElement)}\n\n`
  })
  service.addRule('strike', {
    filter: ['s', 'del'],
    replacement: (content) => (content.trim() ? `~~${content}~~` : content)
  })
  // Imported texts have the look in their style, without a tag for it.
  service.addRule('styled', {
    filter: (node) =>
      node.nodeName === 'SPAN' && /font-weight|font-style|text-decoration/.test(node.style.cssText),
    replacement: (content, node) => {
      const { fontWeight, fontStyle, textDecoration } = (node as HTMLElement).style
      const text = content.trim()
      if (!text || (node as HTMLElement).closest('h1, h2, h3, h4, h5, h6')) return content
      let mark = ''
      if (fontWeight === 'bold' || Number(fontWeight) >= 600) mark += '**'
      if (fontStyle === 'italic') mark += '*'
      if (textDecoration.includes('line-through')) mark += '~~'
      const end = [...mark].reverse().join('')
      // A mark has to touch the text.
      return content.replace(text, () => `${mark}${text}${end}`)
    }
  })
  service.addRule('code', {
    // A block of code is a <code> with its language.
    filter: (node) => node.nodeName === 'CODE' && node.hasAttribute('language'),
    replacement: (_content, node) => {
      const element = node as HTMLElement
      const text = element.textContent || ''
      const fence = text.includes('```') ? '````' : '```'
      return `\n\n${fence}${element.getAttribute('language') || ''}\n${text.replace(/\n$/, '')}\n${fence}\n\n`
    }
  })
  service.addRule('task', {
    filter: (node) => node.nodeName === 'LI' && node.dataset?.type === 'taskItem',
    replacement: (content, node) => {
      const isDone = (node as HTMLElement).dataset.checked === 'true'
      const text = content.trim().replace(/\n+/g, '\n').replace(/\n/g, '\n  ')
      return `- [${isDone ? 'x' : ' '}] ${text}\n`
    }
  })
  // A file of the document has no address outside of it.
  service.addRule('picture', {
    filter: (node) => node.nodeName === 'IMG' && !/^https?:/i.test(node.getAttribute('src') || ''),
    replacement: (_content, node) => {
      const text = (node as HTMLElement).getAttribute('alt')
      return text ? `*[${text}]*` : ''
    }
  })
  const markdown = service.turndown(withDiagrams(html)).trim()
  return markdown && `${markdown}\n`
}
