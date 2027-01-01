import type Konva from 'konva'

/** How many points of the canvas one pixel of the screen is: a slide is shown smaller. */
const pointsPerPixel = (layer: Konva.Layer | null | undefined): number => {
  const box = layer?.getStage()?.container()
  const width = box?.getBoundingClientRect().width
  return box && width ? box.offsetWidth / width : 1
}

/**
 * Handles that a finger can take: as large on each screen, whatever the size of the
 * slide, and with room around them. A mouse keeps the ones of Konva.
 */
export function touchHandles(
  layer: Konva.Layer | null | undefined
): Partial<Konva.TransformerConfig> {
  if (!document.documentElement.hasAttribute('data-touch')) return {}
  const ratio = pointsPerPixel(layer)
  return {
    anchorSize: 12 * ratio,
    anchorCornerRadius: 6 * ratio,
    anchorStrokeWidth: 1.5 * ratio,
    borderStrokeWidth: 1.5 * ratio,
    rotateAnchorOffset: 26 * ratio,
    anchorStyleFunc: (anchor) => anchor.hitStrokeWidth(24 * ratio)
  }
}
