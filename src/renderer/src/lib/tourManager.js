/**
 * Shepherd.js onboarding tours with Svelte 5 step content.
 *
 * Each step mounts a custom Svelte component into Shepherd's `.shepherd-text`.
 */
import Shepherd from 'shepherd.js'
import { mount, unmount } from 'svelte'

import ShepherdTourWrapper from '../components/common/tour/ShepherdTourWrapper.svelte'
import HomeWelcomeStep from '../components/common/tour/steps/HomeWelcomeStep.svelte'
import HomeThemeStep from '../components/common/tour/steps/HomeThemeStep.svelte'
import HomeCreateDocStep from '../components/common/tour/steps/HomeCreateDocStep.svelte'
import EditorRibbonStep from '../components/common/tour/steps/EditorRibbonStep.svelte'
import EditorStyleStep from '../components/common/tour/steps/EditorStyleStep.svelte'
import EditorDeveloperQuestionStep from '../components/common/tour/steps/EditorDeveloperQuestionStep.svelte'
import EditorDevToolsStep from '../components/common/tour/steps/EditorDevToolsStep.svelte'
import { show, hide } from '../stores/common.store'

/**
 * @typedef {import('shepherd.js').Step.StepOptions} StepOptions
 */

const DEFAULT_TOUR_OPTIONS = {
  useModalOverlay: true,
  defaultStepOptions: {
    classes: 'ddoc-shepherd',
    scrollTo: { behavior: 'smooth', block: 'center' },
    cancelIcon: { enabled: true },
    canClickTarget: true
  }
}

/**
 * @param {any} step
 */
function cleanupStepSvelte(step) {
  const state = step && step.__ddocSvelte
  if (!state) return
  try {
    unmount(state.instance)
  } catch {
    // ignore
  }
  try {
    state.host?.remove?.()
  } catch {
    // ignore
  }
  step.__ddocSvelte = null
}

/**
 * Mounts a Svelte component into the current step DOM.
 * @param {any} step
 * @param {any} Component
 * @param {Record<string, any>} props
 */
function mountIntoStep(step, Component, props) {
  cleanupStepSvelte(step)

  const el = step?.getElement?.()
  if (!el) return

  /** @type {HTMLElement | null} */
  const textEl = el.querySelector('.shepherd-text')
  if (!textEl) return

  textEl.innerHTML = ''
  const host = document.createElement('div')
  textEl.appendChild(host)

  const instance = mount(Component, {
    target: host,
    props
  })

  step.__ddocSvelte = { instance, host }
}

/**
 * @param {any} tour
 * @param {any} StepComponent
 * @param {StepOptions} options
 * @param {Record<string, any>} [componentProps]
 */
function addSvelteStep(tour, StepComponent, options, componentProps = {}) {
  const userWhen = options.when || {}
  tour.addStep({
    ...options,
    text: ' ', // ensures `.shepherd-text` exists for mounting
    when: {
      show() {
        const step = this
        const currentStep = tour.steps.indexOf(step) + 1
        mountIntoStep(step, ShepherdTourWrapper, {
          ...componentProps,
          StepComponent,
          // Each step mounts a fresh wrapper; starting from the previous
          // step lets the progress indicator animate instead of jumping.
          previousStep: tour.__ddocLastStep ?? currentStep,
          // Same reason for the height: the new popover starts at the
          // previous step's height and grows or shrinks to its own.
          previousHeight: tour.__ddocLastHeight,
          currentStep,
          totalSteps: tour.steps.length
        })
        tour.__ddocLastStep = currentStep
        try {
          userWhen.show?.call(this)
        } catch {
          // ignore
        }
      },
      'before-hide'() {
        // Measured here, not in hide(): Shepherd sets el.hidden = true just
        // before emitting 'hide', so the element reads 0 there. The next step
        // animates from this height.
        tour.__ddocLastHeight = this.__ddocSvelte?.host?.offsetHeight
      },
      hide() {
        cleanupStepSvelte(this)
        try {
          userWhen.hide?.call(this)
        } catch {
          // ignore
        }
      },
      destroy() {
        cleanupStepSvelte(this)
        try {
          userWhen.destroy?.call(this)
        } catch {
          // ignore
        }
      }
      // do not spread `options.when` to avoid clobbering the Svelte bridge
    }
  })
}

// One tour at a time. The last step of the home tour points at the button that
// creates a document, and doing so starts the editor tour: both used to stay
// open, one popover over the other.
function createTour() {
  Shepherd.activeTour?.cancel()
  return new Shepherd.Tour(DEFAULT_TOUR_OPTIONS)
}

export function startHomeTour() {
  const tour = createTour()

  addSvelteStep(
    tour,
    HomeWelcomeStep,
    {
      id: 'home-welcome',
      buttons: [
        { text: 'Skip tour', classes: 'shepherd-button-skip', action: () => tour.cancel() },
        { text: 'Next', action: () => tour.next() }
      ]
    },
    { __title: 'dynadoc - Privacy First, Performance Oriented' }
  )

  // A phone has the theme in its account sheet.
  const hasThemeSwitcher = document.querySelector('.theme-switcher')?.getClientRects().length
  if (hasThemeSwitcher) addThemeStep(tour)

  addSvelteStep(
    tour,
    HomeCreateDocStep,
    {
      id: 'home-new-doc',
      attachTo: { element: '.btn-new-document', on: 'bottom' },
      buttons: [
        { text: 'Back', classes: 'shepherd-button-secondary', action: () => tour.back() },
        { text: 'Done', action: () => tour.complete() }
      ]
    },
    { __title: 'Create a document' }
  )

  tour.start()
  return tour
}

function addThemeStep(tour) {
  addSvelteStep(
    tour,
    HomeThemeStep,
    {
      id: 'home-theme',
      attachTo: { element: '.theme-switcher', on: 'bottom' },
      buttons: [
        { text: 'Skip tour', classes: 'shepherd-button-skip', action: () => tour.cancel() },
        { text: 'Back', classes: 'shepherd-button-secondary', action: () => tour.back() },
        { text: 'Next', action: () => tour.next() }
      ]
    },
    { __title: 'Theme' }
  )
}

export function startEditorTour() {
  // Start from a known UI state: keep the ribbon hidden so Step 1 click reveals it.
  try {
    hide('ribbon')
  } catch {
    // ignore
  }
  const tour = createTour()

  addSvelteStep(
    tour,
    EditorRibbonStep,
    {
      id: 'editor-ribbon',
      attachTo: { element: '.ribbon-toggle', on: 'bottom' },
      advanceOn: { selector: '.ribbon-toggle, .ribbon-toggle *', event: 'click' },
      buttons: []
    },
    { __title: 'Ribbon HUD' }
  )

  addSvelteStep(
    tour,
    EditorStyleStep,
    {
      id: 'editor-style',
      attachTo: { element: '.style-picker', on: 'bottom' },
      when: {
        show() {
          try {
            show('ribbon')
          } catch {
            // ignore
          }
        }
      },
      buttons: [
        { text: 'Back', classes: 'shepherd-button-secondary', action: () => tour.back() },
        { text: 'Next', action: () => tour.next() }
      ]
    },
    { __title: 'Styles' }
  )

  addSvelteStep(
    tour,
    EditorDeveloperQuestionStep,
    {
      id: 'editor-dev-question',
      buttons: [
        { text: 'No', classes: 'shepherd-button-secondary', action: () => tour.complete() },
        { text: 'Yes', action: () => tour.show('editor-dev-tools') }
      ]
    },
    { __title: 'One quick question' }
  )

  addSvelteStep(
    tour,
    EditorDevToolsStep,
    {
      id: 'editor-dev-tools',
      attachTo: { element: '.editor-controls', on: 'bottom' },
      advanceOn: {
        selector: '.code-editor-toggle, .code-editor-toggle *, .console-toggle, .console-toggle *',
        event: 'click'
      },
      buttons: []
    },
    { __title: 'Dev Tools' }
  )

  tour.start()
  return tour
}
