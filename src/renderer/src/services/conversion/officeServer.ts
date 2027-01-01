import { get } from 'svelte/store'
import { _ } from 'svelte-i18n'
import Platform from '../../libs/platform'
import { authStore, startAuth } from '../../stores/auth.store'
import { openConfirmModal } from '../../stores/confirmModal.store'

// OpenDocument files (.odt, .odp) are converted by the dynadoc server, from and
// to Word and PowerPoint: those the app reads and writes itself.

const ACCEPTED_KEY = 'dynadoc:office-server-accepted'

const PROBLEMS: Record<string, string> = {
  'sign-in': 'Sign in to use OpenDocument files.',
  offline: 'The dynadoc server cannot be reached. Check your internet connection.',
  outdated: 'The dynadoc server cannot convert this type of file yet.',
  failed: 'The server could not convert this file.'
}

/** Nothing is wrong: the user does not want to go on. */
export class StoppedByUser extends Error {
  constructor() {
    super('STOPPED_BY_USER')
  }
}

/**
 * Before a file leaves the computer: asks to sign in when needed, and once for
 * the user's agreement. On the web the documents are on the server already.
 */
export async function askToUseServer(): Promise<boolean> {
  const t = get(_)
  if (!get(authStore).authenticated) {
    const signIn = await openConfirmModal({
      title: t('Sign in required'),
      message: t(
        'OpenDocument files are converted by the dynadoc server. Sign in, then try again.'
      ),
      confirmText: t('Sign in'),
      cancelText: t('Cancel')
    })
    if (signIn) await startAuth('signin')
    return false
  }
  if (!Platform.isDesktopPlatform || localStorage.getItem(ACCEPTED_KEY)) return true
  const accepted = await openConfirmModal({
    title: t('Convert on the dynadoc server?'),
    message: t(
      'OpenDocument files are converted by the dynadoc server. The document is sent there, converted, and not kept.'
    ),
    confirmText: t('Continue'),
    cancelText: t('Cancel')
  })
  if (accepted) localStorage.setItem(ACCEPTED_KEY, '1')
  return accepted
}

export async function convertOffice(
  kind: 'docx-to-odt' | 'odt-to-docx' | 'pptx-to-odp' | 'odp-to-pptx',
  bytes: Uint8Array
): Promise<Uint8Array<ArrayBuffer>> {
  const answer = await window.api.convertOffice(kind, bytes)
  if (answer.ok) return answer.bytes
  console.error('[office server]', kind, answer)
  throw new Error(get(_)(PROBLEMS[answer.reason] || PROBLEMS.failed))
}
