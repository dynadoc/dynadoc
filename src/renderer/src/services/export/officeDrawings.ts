// What a word processor cannot draw by itself: diagrams and charts go in the
// file as the picture shown on the page, and code keeps its lines.

import type { EditorView } from '@tiptap/pm/view'
import { CustomChartExtensionProps } from '../../extensions/tiptap/CustomChartExtension/utils/common.utils'
import { CustomMermaidExtensionProps } from '../../extensions/tiptap/CustomMermaidExtension/utils/common.utils'

const DRAWN: Record<string, { tag: string; selector: string }> = {
  [CustomMermaidExtensionProps.name]: {
    tag: CustomMermaidExtensionProps.tagName,
    selector: '.mermaid-svg svg'
  },
  [CustomChartExtensionProps.name]: {
    tag: CustomChartExtensionProps.tagName,
    selector: '.chart-canvas canvas'
  }
}
/** Sharp on paper, and still a small file. */
const SCALE = 2

type Picture = { data: string; width: number; height: number }

async function loadSvg(
  svg: SVGSVGElement,
  width: number,
  height: number
): Promise<HTMLImageElement> {
  const copy = svg.cloneNode(true) as SVGSVGElement
  copy.setAttribute('width', String(width))
  copy.setAttribute('height', String(height))
  copy.removeAttribute('style')
  const image = new Image()
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    new XMLSerializer().serializeToString(copy)
  )}`
  await image.decode()
  return image
}

async function pictureOf(element: Element): Promise<Picture | null> {
  let width: number
  let height: number
  let source: CanvasImageSource
  if (element instanceof HTMLCanvasElement) {
    width = element.clientWidth
    height = element.clientHeight
    source = element
  } else {
    // As on the page, whatever its zoom.
    const svg = element as SVGSVGElement
    const own = svg.viewBox.baseVal
    width = Math.min(own.width, svg.parentElement?.clientWidth || own.width)
    height = (own.height * width) / (own.width || 1)
    if (!width || !height) return null
    source = await loadSvg(svg, width, height)
  }
  if (!width || !height) return null
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * SCALE)
  canvas.height = Math.round(height * SCALE)
  const context = canvas.getContext('2d')
  if (!context) return null
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(source, 0, 0, canvas.width, canvas.height)
  return {
    data: canvas.toDataURL('image/png'),
    width: Math.round(width),
    height: Math.round(height)
  }
}

/** Puts pictures in `page`, which was made from `from` to `to` of the document. */
export async function drawPictures(
  page: Document,
  view: EditorView,
  from = 0,
  to = view.state.doc.content.size
): Promise<void> {
  const found: Record<string, { title: string; element: Element | null }[]> = {}
  view.state.doc.nodesBetween(from, to, (node, pos) => {
    const drawn = DRAWN[node.type.name]
    if (!drawn) return
    const dom = view.nodeDOM(pos)
    const element = dom instanceof HTMLElement ? dom.querySelector(drawn.selector) : null
    ;(found[drawn.tag] ??= []).push({ title: node.attrs.title || '', element })
  })
  for (const [tag, nodes] of Object.entries(found)) {
    const places = Array.from(page.querySelectorAll(tag))
    for (const [index, place] of places.entries()) {
      const { title = '', element = null } = nodes[index] || {}
      try {
        const picture = element && (await pictureOf(element))
        if (!picture) continue
        const image = page.createElement('img')
        image.src = picture.data
        image.alt = title
        image.width = picture.width
        image.height = picture.height
        const line = page.createElement('p')
        line.style.textAlign = 'center'
        line.append(image)
        place.replaceWith(line)
      } catch (error) {
        console.warn('A drawing is missing from the export', error)
      }
    }
  }
}

/** A converter joins the lines of a text, and takes blanks for one. */
export function keepCodeLines(page: Document): void {
  page.querySelectorAll('code[language], pre').forEach((code) => {
    if (code.parentElement?.closest('pre')) return
    const block = page.createElement('p')
    block.setAttribute(
      'style',
      'font-family:Consolas;font-size:10pt;text-align:left;background-color:#f4f5f7'
    )
    const lines = (code.textContent || '').replace(/\n$/, '').split('\n')
    for (const [index, line] of lines.entries()) {
      if (index) block.append(page.createElement('br'))
      block.append(
        line.replace(/\t/g, '    ').replace(/^ +| {2,}/g, (gap) => '\u00a0'.repeat(gap.length))
      )
    }
    code.replaceWith(block)
  })
}
