/** What the converter does not know of a Word file: it goes around it as marks in the text. */
import { putWordChanges, takeWordChanges } from './docxReviewImport'
import { putWordShapes, takeWordShapes } from './docxShapesImport'

/** The file with marks where its shapes and its changes are. Null when it has none. */
export async function markWordFile(
  file: Uint8Array
): Promise<{ file: Uint8Array; put: (html: string) => string } | null> {
  // The shapes first: the changes would leave their marks in the text of a shape.
  const drawn = await takeWordShapes(file)
  const review = await takeWordChanges(drawn?.file ?? file)
  const marked = review?.file ?? drawn?.file
  if (!marked) return null
  return {
    file: marked,
    put: (html) => {
      const text = review ? putWordChanges(html, review.changes) : html
      return drawn ? putWordShapes(text, drawn.shapes) : text
    }
  }
}
