/** A change of the page numbers, as a step of the editor: undo and redo go through it. */
import type { Node as PMNode } from '@tiptap/pm/model'
import { Step, StepResult } from '@tiptap/pm/transform'
import { readPageNumbers, type PageNumbers } from './pageNumbers'

export class PageNumbersStep extends Step {
  constructor(
    readonly before: PageNumbers,
    readonly after: PageNumbers
  ) {
    super()
  }

  /** The text stays as it is. */
  apply(doc: PMNode): StepResult {
    return StepResult.ok(doc)
  }

  invert(): PageNumbersStep {
    return new PageNumbersStep(this.after, this.before)
  }

  map(): PageNumbersStep {
    return this
  }

  toJSON(): { stepType: string; before: PageNumbers; after: PageNumbers } {
    return { stepType: 'pageNumbers', before: this.before, after: this.after }
  }

  static fromJSON(_schema: unknown, json: Record<string, unknown>): PageNumbersStep {
    return new PageNumbersStep(readPageNumbers(json.before), readPageNumbers(json.after))
  }
}

Step.jsonID('pageNumbers', PageNumbersStep)
