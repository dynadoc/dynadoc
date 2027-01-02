/** The review tools of the ribbon: comments, tracked changes and comparison. */
import Layout from '../../layout/layout'
import GenericFormattingComponent from './GenericFormattingComponent.svelte'
import { setSpelling } from '../../../../stores/spelling.store'
import { compareWithFile } from '../../../../services/compare'
import { GenericFormatingEditorCommands } from './commands/GenericFormatingEditorCommands.svelte'
import { openPane } from '../../../../services/view/documentView'
import {
  areCommentsShown,
  deleteAllComments,
  deleteComments,
  hasChanges,
  isOnChange,
  isOnComment,
  markupMode,
  nextChange,
  nextComment,
  openReview,
  readAloud,
  replyHere,
  resolveHere,
  setMarkup,
  setTracking,
  settleAll,
  settleHere,
  showComments,
  startComment,
  type MarkupMode
} from '../../../../services/review'

const _ = (key: string): string => key
const icon = (name: string, size = 20): string =>
  `<i class="ph-light ${name}" style="font-size: ${size}px"></i>`
const small = (name: string): string => icon(name, 17)
const separator = { __type: 'separator' }

type Item = Record<string, unknown>

const item = (label: string, name: string, onClick: () => unknown, rest: Item = {}): Item => ({
  __icon: small(name),
  __label: label,
  __onClick: onClick,
  ...rest
})

const tool = (
  label: string,
  name: string,
  description: string,
  onClick: () => unknown,
  items?: Item[]
): { component: typeof GenericFormattingComponent; props: Item } => ({
  component: GenericFormattingComponent,
  props: {
    __icon: icon(name),
    __label: label,
    __description: description,
    __onClick: onClick,
    ...(items
      ? {
          __layout: Layout.LAYOUT.SELECT,
          __selectData: [],
          __selectDataProps: { __items: items }
        }
      : { __layout: Layout.LAYOUT.ROW })
  }
})

const onComment = {
  __disabled: (): boolean => !isOnComment(),
  __tooltip: _('Put the cursor in a commented text.')
}
const onAnyChange = {
  __disabled: (): boolean => !hasChanges(),
  __tooltip: _('There are no tracked changes.')
}
const onChange = {
  __disabled: (): boolean => !isOnChange(),
  __tooltip: _('Put the cursor in a change.')
}

const markup = (mode: MarkupMode, label: string, name: string): Item =>
  item(label, name, () => setMarkup(mode), { __active: () => markupMode() === mode })

export const reviewItems = {
  CommentSelect: tool(
    _('New Comment'),
    'ph-chat-circle-text',
    _('Write a comment about the selection, or about the word at the cursor.'),
    startComment,
    [
      item(_('New Comment'), 'ph-chat-circle-text', startComment),
      item(_('Reply'), 'ph-arrow-bend-up-left', replyHere, onComment),
      item(_('Resolve or reopen'), 'ph-check-circle', resolveHere, onComment),
      separator,
      item(_('All comments'), 'ph-chats', () => openReview('comments')),
      item(_('Show in the margin'), 'ph-sidebar-simple', () => showComments(), {
        __active: areCommentsShown
      })
    ]
  ),
  CommentDismissSelect: tool(
    _('Delete'),
    'ph-trash',
    _('Delete the comment at the cursor.'),
    () => deleteComments('here'),
    [
      item(_('Delete Comment'), 'ph-trash', () => deleteComments('here'), onComment),
      item(_('Delete the resolved ones'), 'ph-check-circle', () => deleteComments('resolved')),
      item(_('Delete all comments…'), 'ph-trash-simple', deleteAllComments)
    ]
  ),
  CommentPreviousSelect: tool(_('Previous'), 'ph-arrow-up', _('Go to the comment before.'), () =>
    nextComment(-1)
  ),
  CommentNextSelect: tool(_('Next'), 'ph-arrow-down', _('Go to the next comment.'), () =>
    nextComment(1)
  ),

  TrackChangesSelect: tool(
    _('Track Changes'),
    'ph-note-pencil',
    _('Keep what each person adds, deletes and formats, to accept or reject it later.'),
    () => setTracking()
  ),
  ReviewShowMarkupSelect: tool(
    _('Show'),
    'ph-eye',
    _('Choose how changes look in the text.'),
    () => openReview('changes'),
    [
      markup('all', _('All changes'), 'ph-git-diff'),
      markup('simple', _('Final text, with a line in the margin'), 'ph-text-align-left'),
      markup('none', _('Final text only'), 'ph-file-text'),
      markup('original', _('Text from before'), 'ph-clock-counter-clockwise')
    ]
  ),
  ReviewPaneSelect: tool(
    _('Review Pane'),
    'ph-list-checks',
    _('See every change and every comment in a list.'),
    () => openPane('review')
  ),

  AcceptRevisionSelect: tool(
    _('Accept'),
    'ph-check',
    _('Accept the change at the cursor or in the selection, and go to the next one.'),
    () => settleHere(true),
    [
      item(_('Accept and go to the next'), 'ph-check', () => settleHere(true), onAnyChange),
      item(_('Accept this change'), 'ph-check', () => settleHere(true, false), onChange),
      separator,
      item(_('Accept all'), 'ph-checks', () => settleAll(true), onAnyChange)
    ]
  ),
  RejectRevisionSelect: tool(
    _('Reject'),
    'ph-x',
    _('Reject the change at the cursor or in the selection, and go to the next one.'),
    () => settleHere(false),
    [
      item(_('Reject and go to the next'), 'ph-x', () => settleHere(false), onAnyChange),
      item(_('Reject this change'), 'ph-x', () => settleHere(false, false), onChange),
      separator,
      item(_('Reject all'), 'ph-x-square', () => settleAll(false), onAnyChange)
    ]
  ),
  PreviousRevisionSelect: tool(_('Previous'), 'ph-arrow-up', _('Go to the change before.'), () =>
    nextChange(-1)
  ),
  NextRevisionSelect: tool(_('Next'), 'ph-arrow-down', _('Go to the next change.'), () =>
    nextChange(1)
  ),

  ReviewCompareSelect: tool(
    _('Compare'),
    'ph-columns',
    _('See how another version differs: its differences come here as tracked changes.'),
    compareWithFile
  ),
  SpellingSelect: tool(
    _('Spelling'),
    'ph-text-aa',
    _('Underline the words that may be misspelled.'),
    () => setSpelling()
  ),
  WordCountSelect: tool(
    _('Word Count'),
    'ph-list-numbers',
    _('Count the words, the characters and the pages.'),
    () => GenericFormatingEditorCommands.reviewWordCount()
  ),
  AccessibilitySelect: tool(
    _('Accessibility'),
    'ph-person-arms-spread',
    _('Look for what makes the text hard to read for some people.'),
    () => GenericFormatingEditorCommands.accessibilityCheck()
  ),
  ReadAloudSelect: tool(
    _('Read aloud'),
    'ph-speaker-high',
    _('Read the selection, or the text from the cursor on. Click again to stop.'),
    readAloud
  )
}
