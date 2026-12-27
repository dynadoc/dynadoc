import type { Locator } from '@playwright/test'

/** Contrast of each element's text against the backgrounds painted under it. */
export async function contrasts(
  elements: Locator
): Promise<Array<{ text: string; ratio: number }>> {
  return elements.evaluateAll((nodes) => {
    const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
    /** Paints the CSS colours over each other and reads the result. */
    const paint = (colors: string[]): number[] => {
      context.clearRect(0, 0, 1, 1)
      for (const color of colors) {
        context.fillStyle = color
        context.fillRect(0, 0, 1, 1)
      }
      return Array.from(context.getImageData(0, 0, 1, 1).data.slice(0, 3))
    }
    const luminance = (rgb: number[]): number => {
      const [r, g, b] = rgb.map((channel) => {
        const c = channel / 255
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    return nodes.map((node) => {
      const backgrounds: string[] = []
      for (let el: Element | null = node; el; el = el.parentElement) {
        backgrounds.unshift(getComputedStyle(el).backgroundColor)
      }
      const back = luminance(paint(backgrounds))
      const front = luminance(paint([...backgrounds, getComputedStyle(node).color]))
      const ratio = (Math.max(back, front) + 0.05) / (Math.min(back, front) + 0.05)
      return { text: node.textContent?.trim() ?? '', ratio }
    })
  })
}
