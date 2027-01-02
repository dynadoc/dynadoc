<script lang="ts">
  import { isOnChange, isOnComment, replyHere, settleHere } from '../../../../services/review'
  import { askCondition, hideSelection, openProtection } from '../../../../services/contentTools'
  import { computePosition, flip, shift, offset } from '@floating-ui/dom'
  import { get } from 'svelte/store'
  import type { Editor } from '@tiptap/core'
  import { NodeSelection } from 'prosemirror-state'
  import { listMarkerSelectionKey } from '../../../../extensions/tiptap/CustomListStyleExtension/CustomListStyleExtension'
  import ContextMenuRow from './ContextMenuRow.svelte'
  import type { ContextMenuItem } from '../utils/utils'
  import { _, _ as base_ } from 'svelte-i18n'
  import {
    GenericFormatingEditorCommands,
    GenericFormattingComponentMap
  } from '../../actions/formatting'
  import {
    merge,
    openSheets,
    openTableDialog,
    setVerticalAlign,
    tableStatus,
    toggleSheet
  } from '../../actions/formatting/table/tableActions'
  import {
    deleteItems,
    directionItems,
    fitItems,
    insertItems,
    selectItems,
    splitTableItems
  } from '../../actions/formatting/table/tableMenus'
  import type { TableDialogView } from '../../../../stores/tableDialog.store'
  import type { DropdownItem } from '../../dropdown/types'
  import {
    exportSelectionToFile,
    exportTablesToFile
  } from '../../../../services/export/editorExport.service'
  import { MAX_LEVELS } from '../../../../extensions/tiptap/CustomListStyleExtension/listLevels'
  import {
    canContinue,
    currentItem
  } from '../../../../extensions/tiptap/CustomListStyleExtension/listStructure'
  import { isOpenShape } from '../../../../extensions/tiptap/CustomShapeExtension/paintShape'
  import {
    changeSelected,
    duplicateSelected,
    flipSelected,
    groupSelected,
    orderSelected,
    removeSelected,
    rotateSelected,
    selectedShapes
  } from '../../../../extensions/tiptap/CustomShapeExtension/shapeActions'
  import { WRAPS } from '../../../../extensions/tiptap/CustomShapeExtension/shapeChoices'
  import { shapeViewOf } from '../../../../extensions/tiptap/CustomShapeExtension/ShapeView'
  import { _$_shapeDialog, _$_shapeSelection } from '../../../../stores/shape.store'
  import { _$_listDialog } from '../../../../stores/listDialog.store'
  import { _$_isPasteSpecial } from '../../../../stores/pasteSpecial.store'
  import { _$_wysiwygEditorsList } from '../../../../stores/editor.store'
  import { openTextInputModal } from '../../../../stores/textInputModal.store'
  import { onDestroy, onMount } from 'svelte'
  import { fluentUIcons } from '../../icons/Icons'

  type InternalContextMenuItem = ContextMenuItem & {
    hidden?: boolean
  }

  type EditorContext = {
    hasEditor: boolean
    hasSelection: boolean
    selectionText: string
    inTable: boolean
    inHeading: boolean
    headingLevel: number | null
    inParagraph: boolean
    inBulletList: boolean
    inOrderedList: boolean
    inTaskList: boolean
    inLink: boolean
    inCode: boolean
    inCodeBlock: boolean
    inBlockquote: boolean
    listItemSelected: boolean
    listLevel: number
    canContinueList: boolean
  }

  // --- Props ---
  let {
    __x = 0,
    __y = 0,
    __show = $bindable(false),
    __menuItems = [],
    __menuRef = $bindable<HTMLElement | null>(null)
  } = $props<{
    __x: number
    __y: number
    __show: boolean
    __menuItems: ContextMenuItem[]
    __menuRef?: HTMLElement | null
  }>()

  let menuEl = $state<HTMLElement | null>(null)
  let scrollEl = $state<HTMLElement | null>(null)
  let canScrollUp = $state(false)
  let canScrollDown = $state(false)
  let activeEditor = $state<Editor | null>(null)
  let unsubscribeActiveEditor: (() => void) | null = null
  let detachEditorListeners: (() => void) | null = null

  let editorContext = $state<EditorContext>({
    hasEditor: false,
    hasSelection: false,
    selectionText: '',
    inTable: false,
    inHeading: false,
    headingLevel: null,
    inParagraph: false,
    inBulletList: false,
    inOrderedList: false,
    inTaskList: false,
    inLink: false,
    inCode: false,
    inCodeBlock: false,
    inBlockquote: false,
    listItemSelected: false,
    listLevel: 0,
    canContinueList: false
  })

  let computedFallbackMenu = $state<InternalContextMenuItem[]>([])
  const t = (key: string, options?: { values: Record<string, number> }): string =>
    get(base_)(key, options)

  const usingExternalMenu = $derived(Array.isArray(__menuItems) && __menuItems.length > 0)
  const rawMenuItems = $derived(
    usingExternalMenu ? (__menuItems as InternalContextMenuItem[]) : computedFallbackMenu
  )
  // As in Word and WPS: cut, copy and paste come first, whatever else there is.
  const visibleMenuItems = $derived(
    pruneHiddenMenuItems(rawMenuItems).sort((a, b) => (a.group ?? 9) - (b.group ?? 9))
  )

  type Run = (action: () => unknown) => void
  /** The actions of a table, in the order of the right-click menu of WPS and Word. */
  /** What is done with the selected shapes, in the order of WPS. */
  function shapeItems(run: Run): ContextMenuItem[] {
    const found = selectedShapes()
    if (!found.length) return []
    const shape = found[found.length - 1].shape
    const isMany = found.length > 1
    const isGrouped = found.some(({ shape: { group } }) => group)
    const icon = (name: string): string => `ph-light ph-${name}`
    const item = (
      label: string,
      name: string,
      action: () => unknown,
      group = 1.01
    ): ContextMenuItem => ({ label, icon: icon(name), group, action: () => run(action) })
    const editor = get(_$_shapeSelection)?.editor
    return [
      ...(isMany || isOpenShape(shape)
        ? []
        : [
            item('Edit text', 'text-t', () => editor && shapeViewOf(editor.view, shape.id)?.write())
          ]),
      item('Duplicate', 'copy-simple', duplicateSelected),
      {
        label: 'Order',
        icon: icon('stack'),
        group: 1.01,
        children: [
          item('Bring to Front', 'selection-foreground', () => orderSelected('front')),
          item('Send to Back', 'selection-background', () => orderSelected('back')),
          item('Bring Forward', 'arrow-up', () => orderSelected('forward')),
          item('Send Backward', 'arrow-down', () => orderSelected('backward'))
        ]
      },
      {
        label: 'Wrap Text',
        icon: icon('text-align-justify'),
        group: 1.01,
        children: WRAPS.map(({ id, name }) => ({
          ...item(name, 'text-align-left', () => changeSelected({ wrap: id })),
          active: shape.wrap === id
        }))
      },
      {
        label: 'Rotate',
        icon: icon('arrow-clockwise'),
        group: 1.01,
        children: [
          item('Rotate Right 90°', 'arrow-clockwise', () => rotateSelected(90)),
          item('Rotate Left 90°', 'arrow-counter-clockwise', () => rotateSelected(-90)),
          item('Flip Horizontal', 'flip-horizontal', () => flipSelected('flipH')),
          item('Flip Vertical', 'flip-vertical', () => flipSelected('flipV'))
        ]
      },
      ...(isMany && !isGrouped ? [item('Group', 'selection-all', () => groupSelected(true))] : []),
      ...(isGrouped ? [item('Ungroup', 'selection-slash', () => groupSelected(false))] : []),
      item('Shape Options', 'sliders-horizontal', () => _$_shapeDialog.set(true)),
      item('Delete', 'trash', removeSelected)
    ]
  }

  function tableItems(run: Run): ContextMenuItem[] {
    const status = tableStatus()
    const isMany = !!status?.canMerge
    const list = (items: DropdownItem[]): ContextMenuItem[] =>
      items
        .filter((item) => item.__type !== 'separator')
        .map((item) => ({
          label: item.__label ?? '',
          iconHtml: item.__icon,
          action: () => run(() => item.__onClick?.())
        }))
    const icon = (name: string): string => `ph-light ph-${name}`
    const dialog = (view: TableDialogView) => () => run(() => openTableDialog(view))
    return [
      {
        icon: icon('rows-plus-bottom'),
        label: 'Insert',
        group: 1.01,
        children: list(insertItems())
      },
      isMany
        ? {
            icon: icon('arrows-merge'),
            label: 'Merge Cells',
            group: 1.01,
            action: () => run(merge)
          }
        : {
            icon: icon('arrows-split'),
            label: 'Split Cells...',
            group: 1.01,
            action: dialog('split')
          },
      { icon: icon('trash'), label: 'Delete', group: 1.01, children: list(deleteItems()) },
      { icon: icon('selection-all'), label: 'Select', group: 1.02, children: list(selectItems()) },
      {
        icon: icon('arrows-out-line-horizontal'),
        label: 'AutoFit',
        group: 1.02,
        children: list(fitItems())
      },
      {
        icon: icon('square-split-vertical'),
        label: 'Split Table',
        group: 1.02,
        children: list(splitTableItems())
      },
      {
        icon: icon('sliders-horizontal'),
        label: 'Borders and Shading...',
        group: 1.03,
        action: dialog('borders')
      },
      {
        icon: icon('align-center-vertical'),
        label: 'Cell Alignment',
        group: 1.03,
        children: (['top', 'middle', 'bottom'] as const).map((place) => ({
          icon: icon(`align-${place === 'middle' ? 'center-vertical' : place}`),
          label: `Align ${place[0].toUpperCase()}${place.slice(1)}`,
          action: () => run(() => setVerticalAlign(place))
        }))
      },
      {
        icon: icon('text-t'),
        label: 'Text Direction',
        group: 1.03,
        children: list(directionItems())
      },
      {
        icon: icon('calculator'),
        label: 'Formula',
        group: 1.04,
        action: dialog('formula')
      },
      ...(status?.canBeSheet
        ? [
            {
              icon: icon(status.isSheet ? 'check' : 'function'),
              label: 'Calculate in Table',
              group: 1.04,
              action: () => run(toggleSheet)
            },
            {
              icon: icon('grid-nine'),
              label: 'Table Sheets',
              group: 1.04,
              action: () => run(openSheets)
            }
          ]
        : []),
      {
        icon: icon('table'),
        label: 'Table Properties...',
        group: 1.03,
        action: dialog('properties')
      }
    ]
  }

  const _quick = $derived(visibleMenuItems.filter((item) => item.group === 0))
  const _items = $derived(visibleMenuItems.filter((item) => item.group !== 0))

  // Position logic
  $effect(() => {
    if (__show && menuEl) {
      updateMenuPosition()
      requestAnimationFrame(() => updateScrollState())
    }
  })

  $effect(() => {
    if (menuEl) {
      __menuRef = menuEl
    }
  })

  $effect(() => {
    if (!usingExternalMenu) {
      const items = buildEditorContextMenu(editorContext)
      // A shape has no words, lists or titles: cut, copy, paste and what is done with it.
      computedFallbackMenu = selectedShapes().length
        ? items.filter(
            ({ inline, group = 9, label }) =>
              !inline && group <= 1.01 && label !== 'Delete Selection'
          )
        : items
    }
  })

  function resolveComponentAction(
    key: keyof typeof GenericFormattingComponentMap
  ): (() => void) | undefined {
    const source = GenericFormattingComponentMap[key]
    if (!source) return undefined
    const props = typeof source.props === 'function' ? source.props({}) : source.props
    return props?.__onClick as (() => void) | undefined
  }

  function run(action: () => unknown) {
    try {
      action()
    } catch (error) {
      console.error('[ContextMenuWidget] action failed', error)
    }
  }

  const runCommand = (
    name: keyof typeof GenericFormatingEditorCommands,
    fallback?: () => unknown
  ) => {
    const fn = (GenericFormatingEditorCommands as any)?.[name]
    if (typeof fn === 'function') return fn()
    return fallback?.()
  }

  function can(check: (editor: Editor) => boolean): boolean {
    if (!activeEditor) return false
    try {
      return Boolean(check(activeEditor))
    } catch {
      return false
    }
  }

  function detectHeadingLevel(editor: Editor): number | null {
    for (let level = 1; level <= 6; level += 1) {
      if (editor.isActive('heading', { level })) return level
    }
    return null
  }

  function updateEditorContext(editor: Editor | null) {
    if (!editor) {
      editorContext = {
        hasEditor: false,
        hasSelection: false,
        selectionText: '',
        inTable: false,
        inHeading: false,
        headingLevel: null,
        inParagraph: false,
        inBulletList: false,
        inOrderedList: false,
        inTaskList: false,
        inLink: false,
        inCode: false,
        inCodeBlock: false,
        inBlockquote: false,
        listItemSelected: false,
        listLevel: 0,
        canContinueList: false
      }
      return
    }

    const { from, to, empty } = editor.state.selection
    const markerSelection =
      editor.state.selection instanceof NodeSelection &&
      editor.state.selection.node?.type?.name === 'listItem'
    const listMarkerState = listMarkerSelectionKey.getState(editor.state)
    const listItemSelected = markerSelection || listMarkerState?.listPos != null
    const text = empty ? '' : editor.state.doc.textBetween(from, to, ' ', ' ').trim()
    const headingLevel = detectHeadingLevel(editor)

    editorContext = {
      hasEditor: true,
      hasSelection: !empty,
      selectionText: text,
      inTable:
        editor.isActive('table') || editor.isActive('tableRow') || editor.isActive('tableCell'),
      inHeading: headingLevel !== null,
      headingLevel,
      inParagraph: editor.isActive('paragraph'),
      inBulletList: editor.isActive('bulletList'),
      inOrderedList: editor.isActive('orderedList'),
      inTaskList: editor.isActive('taskList'),
      inLink: editor.isActive('link'),
      inCode: editor.isActive('code'),
      inCodeBlock: editor.isActive('codeBlock'),
      inBlockquote: editor.isActive('blockquote'),
      listItemSelected,
      listLevel: currentItem(editor.state)?.level ?? 0,
      canContinueList: canContinue(editor.state)
    }
  }

  function bindEditor(editor: Editor | null) {
    if (detachEditorListeners) {
      detachEditorListeners()
      detachEditorListeners = null
    }
    activeEditor = editor

    if (!editor) {
      updateEditorContext(null)
      return
    }

    const sync = () => updateEditorContext(editor)
    editor.on('selectionUpdate', sync)
    editor.on('focus', sync)
    editor.on('blur', sync)
    editor.on('transaction', sync)
    sync()

    detachEditorListeners = () => {
      editor.off('selectionUpdate', sync)
      editor.off('focus', sync)
      editor.off('blur', sync)
      editor.off('transaction', sync)
    }
  }

  function pruneHiddenMenuItems(items: InternalContextMenuItem[]): ContextMenuItem[] {
    const result: ContextMenuItem[] = []

    for (const item of items || []) {
      if (item?.hidden) continue

      let children: ContextMenuItem[] | undefined = undefined
      if (item.children?.length) {
        children = pruneHiddenMenuItems(item.children as InternalContextMenuItem[])
      }

      // Drop empty submenu containers.
      if (item.children && (!children || children.length === 0)) continue

      result.push({
        ...item,
        children
      })
    }

    return result
  }

  function updateScrollState() {
    if (!scrollEl) {
      canScrollUp = false
      canScrollDown = false
      return
    }
    const { scrollTop, scrollHeight, clientHeight } = scrollEl
    canScrollUp = scrollTop > 4
    canScrollDown = scrollTop + clientHeight < scrollHeight - 4
  }

  function scrollMenuBy(delta: number) {
    if (!scrollEl) return
    scrollEl.scrollBy({ top: delta, behavior: 'smooth' })
  }

  function buildEditorContextMenu(ctx: EditorContext): InternalContextMenuItem[] {
    const insertLinkAction = resolveComponentAction('HyperlinkSelect')
    const aiAction = resolveComponentAction('GenerateWithAI')
    const variableAction = resolveComponentAction('VariableSelect')
    const commentAction = resolveComponentAction('CommentSelect')
    const insertSpreadsheetAction = resolveComponentAction('WorksheetSelect')
    const insertSlideAction = resolveComponentAction('SlideSelect')
    const insertDesignAction = resolveComponentAction('DesignSelect')

    const inAnyList =
      ctx.inBulletList || ctx.inOrderedList || ctx.inTaskList || ctx.listItemSelected

    return [
      // GROUP 0: QUICK BAR
      {
        icon: 'ph-bold ph-text-bolder',
        label: 'Bold',
        action: () => run(() => activeEditor?.chain().focus().toggleBold().run()),
        group: 0,
        inline: true,
        disabled:
          !ctx.hasEditor ||
          !can((e) => e.can().chain().focus().toggleBold().run()) ||
          ctx.inCodeBlock
      },
      {
        icon: 'ph-bold ph-text-italic',
        label: 'Italic',
        action: () => run(() => activeEditor?.chain().focus().toggleItalic().run()),
        group: 0,
        inline: true,
        disabled:
          !ctx.hasEditor ||
          !can((e) => e.can().chain().focus().toggleItalic().run()) ||
          ctx.inCodeBlock
      },
      {
        icon: 'ph-bold ph-text-underline',
        label: 'Underline',
        action: () => run(() => activeEditor?.chain().focus().toggleUnderline().run()),
        group: 0,
        inline: true,
        disabled:
          !ctx.hasEditor ||
          !can((e) => e.can().chain().focus().toggleUnderline().run()) ||
          ctx.inCodeBlock
      },
      {
        icon: 'ph-bold ph-list-bullets',
        label: 'Bullets',
        action: () => run(() => activeEditor?.chain().focus().toggleBulletList().run()),
        group: 0,
        inline: true,
        disabled: !ctx.hasEditor || ctx.inCodeBlock
      },
      {
        icon: ctx.inLink ? 'ph-bold ph-link-break' : 'ph-bold ph-link',
        label: ctx.inLink ? 'Remove Link' : 'Add Link',
        action: () =>
          run(() => {
            if (ctx.inLink) {
              activeEditor?.chain().focus().unsetLink().run()
              return
            }
            insertLinkAction?.()
          }),
        group: 0,
        inline: true,
        disabled: !ctx.hasEditor || (!ctx.inLink && !ctx.hasSelection)
      },

      // GROUP 1.2: EXPORT
      {
        icon: 'ph-bold ph-export',
        label: 'Export Selection',
        group: 1.2,
        hidden: !ctx.hasSelection,
        children: [
          {
            icon: 'ph-bold ph-code',
            label: 'HTML',
            action: () => run(() => exportSelectionToFile({ format: 'html' }))
          },
          {
            icon: 'ph-bold ph-text-aa',
            label: 'Markdown',
            action: () => run(() => exportSelectionToFile({ format: 'markdown' }))
          },
          {
            icon: 'ph-bold ph-file-text',
            label: 'Text',
            action: () => run(() => exportSelectionToFile({ format: 'txt' }))
          }
        ]
      },
      {
        icon: 'ph-bold ph-table',
        label: 'Export Tables',
        group: 1.2,
        hidden: !ctx.inTable,
        children: [
          {
            icon: 'ph-bold ph-file-csv',
            label: 'CSV',
            action: () => run(() => exportTablesToFile({ format: 'csv', scope: 'all' }))
          },
          {
            icon: 'ph-bold ph-code',
            label: 'HTML',
            action: () => run(() => exportTablesToFile({ format: 'html', scope: 'all' }))
          },
          {
            icon: 'ph-bold ph-text-aa',
            label: 'Markdown',
            action: () => run(() => exportTablesToFile({ format: 'markdown', scope: 'all' }))
          }
        ]
      },

      // GROUP 0.8: INSERT (ONLY WHEN NO TEXT SELECTION)
      {
        icon: 'ph-bold ph-plus-circle',
        // In a table "Insert" is for its rows and columns.
        label: ctx.inTable ? 'Insert Object' : 'Insert',
        group: 1.1,
        hidden: ctx.hasSelection,
        children: [
          {
            icon: 'ph-light ph-brackets-curly',
            label: 'Variable',
            action: () => runCommand('insertVariable', () => variableAction?.())
          },
          {
            icon: 'ph-bold ph-table',
            label: 'Spreadsheet',
            action: () => runCommand('insertSpreadsheet', () => insertSpreadsheetAction?.())
          },
          {
            icon: 'ph-bold ph-slideshow',
            label: 'Slide',
            action: () => runCommand('insertSlide', () => insertSlideAction?.())
            // action: () => run(() => insertSlideAction?.())
          },
          {
            icon: 'ph-bold ph-pen-nib',
            label: 'Design Canvas',
            action: () => runCommand('insertDesign', () => insertDesignAction?.())
          },
          {
            iconHtml: fluentUIcons.fluentUIconSurvey,
            label: 'Form',
            color: 'text-red-600',
            action: () => runCommand('insertSurvey', () => {})
          },
          {
            icon: 'ph-light ph-brackets-angle',
            label: 'Code Block',
            action: () => runCommand('insertMonacoCodeBlock', () => {})
          }
        ]
      },

      // GROUP 0.5: LISTS, in the order of WPS
      ...shapeItems(run),
      ...(ctx.inTable ? tableItems(run) : []),
      {
        icon: 'ph-bold ph-arrow-counter-clockwise',
        label: 'Restart Numbering',
        group: 0.5,
        hidden: !ctx.inOrderedList,
        action: () => run(() => GenericFormatingEditorCommands.setListNumber(1))
      },
      {
        icon: 'ph-bold ph-list-numbers',
        label: 'Continue Numbering',
        group: 0.5,
        hidden: !ctx.inOrderedList,
        disabled: !ctx.canContinueList,
        action: () => run(() => GenericFormatingEditorCommands.continueListNumber())
      },
      {
        icon: 'ph-bold ph-hash',
        label: 'Set Numbering Value...',
        group: 0.5,
        hidden: !ctx.inOrderedList,
        action: () => run(() => _$_listDialog.set('value'))
      },
      {
        icon: 'ph-bold ph-text-indent',
        label: 'Adjust List Indents...',
        group: 0.5,
        hidden: !ctx.inOrderedList && !ctx.inBulletList,
        action: () => run(() => _$_listDialog.set('indents'))
      },
      {
        icon: 'ph-bold ph-list-dashes',
        label: 'Change List Level',
        group: 0.5,
        hidden: !inAnyList,
        children: Array.from({ length: MAX_LEVELS }, (_value, level) => ({
          label: t('Level {number}', { values: { number: level + 1 } }),
          active: ctx.listLevel === level,
          action: () => run(() => activeEditor?.chain().focus().setListLevel(level).run())
        }))
      },
      {
        icon: 'ph-bold ph-paint-brush',
        label: 'Format Bullet/Number',
        group: 0.5,
        hidden: !ctx.listItemSelected,
        children: [
          {
            icon: 'ph-bold ph-text-aa',
            label: 'Match Text Style',
            action: () => run(() => GenericFormatingEditorCommands.setListMarkerMatchContent(true))
          },
          {
            icon: 'ph-bold ph-paint-brush',
            label: 'Marker Color...',
            action: () =>
              run(async () => {
                const color = await openTextInputModal({
                  title: t('Marker color'),
                  message: t('Enter a color (hex or name)'),
                  placeholder: '#2d6cff',
                  confirmText: t('Apply')
                })
                if (color) {
                  GenericFormatingEditorCommands.setListMarkerColor(color.toString())
                }
              })
          },
          {
            icon: 'ph-bold ph-text-aa',
            label: 'Marker Size...',
            action: () =>
              run(async () => {
                const size = await openTextInputModal({
                  title: t('Marker size'),
                  message: t('Enter size (e.g. 14px, 0.9em)'),
                  placeholder: '1em',
                  confirmText: t('Apply')
                })
                if (size) {
                  GenericFormatingEditorCommands.setListMarkerSize(size.toString())
                }
              })
          },
          {
            icon: 'ph-bold ph-bold',
            label: 'Marker Weight',
            children: [
              {
                icon: 'ph-bold ph-bold',
                label: 'Bold',
                action: () => run(() => GenericFormatingEditorCommands.setListMarkerWeight('700'))
              },
              {
                icon: 'ph-bold ph-text-aa',
                label: 'Normal',
                action: () => run(() => GenericFormatingEditorCommands.setListMarkerWeight('400'))
              }
            ]
          },
          {
            icon: 'ph-bold ph-eraser',
            label: 'Reset Marker Style',
            action: () => run(() => GenericFormatingEditorCommands.clearListMarkerStyle())
          }
        ]
      },
      {
        icon: 'ph-bold ph-arrow-u-up-left',
        label: 'Decrease Indent',
        group: 0.5,
        hidden: !inAnyList,
        action: () => run(() => GenericFormatingEditorCommands.outdent()),
        disabled: ctx.inCodeBlock
      },
      {
        icon: 'ph-bold ph-arrow-u-up-right',
        label: 'Increase Indent',
        group: 0.5,
        hidden: !inAnyList,
        action: () => run(() => GenericFormatingEditorCommands.indent()),
        disabled: ctx.inCodeBlock
      },

      // GROUP 1: CLIPBOARD / BASIC EDIT
      {
        icon: 'ph-bold ph-scissors',
        label: 'Cut',
        shortcut: '⌘X',
        group: 1,
        action: () => run(() => GenericFormatingEditorCommands.cut()),
        disabled: !ctx.hasSelection
      },
      {
        icon: 'ph-bold ph-copy',
        label: 'Copy',
        shortcut: '⌘C',
        group: 1,
        action: () => run(() => GenericFormatingEditorCommands.copy()),
        disabled: !ctx.hasSelection
      },
      {
        icon: 'ph-bold ph-copy',
        label: 'Copy as Text',
        shortcut: '⇧⌘C',
        group: 1,
        action: () => run(() => GenericFormatingEditorCommands.copyAsText()),
        disabled: !ctx.hasSelection
      },
      {
        icon: 'ph-bold ph-clipboard-text',
        label: 'Paste',
        shortcut: '⌘V',
        group: 1,
        action: () => run(() => GenericFormatingEditorCommands.paste())
      },
      {
        icon: 'ph-bold ph-clipboard',
        label: 'Paste Options',
        group: 1,
        children: [
          {
            icon: 'ph-bold ph-paint-brush',
            label: 'Keep Source Formatting',
            action: () => run(() => GenericFormatingEditorCommands.paste('source'))
          },
          {
            icon: 'ph-bold ph-text-t',
            label: 'Matching Current Format',
            action: () => run(() => GenericFormatingEditorCommands.paste('match'))
          },
          {
            icon: 'ph-bold ph-text-aa',
            label: 'Unformatted Text',
            shortcut: '⇧⌘V',
            action: () => run(() => GenericFormatingEditorCommands.paste('text'))
          },
          {
            icon: 'ph-bold ph-link-simple',
            label: 'Paste as Reference',
            action: () => run(() => GenericFormatingEditorCommands.pasteAsReference())
          },
          {
            icon: 'ph-bold ph-sliders-horizontal',
            label: 'Paste Special...',
            action: () => run(() => _$_isPasteSpecial.set(true))
          }
        ]
      },
      {
        icon: 'ph-bold ph-trash',
        label: 'Delete Selection',
        shortcut: '⌫',
        group: 1,
        action: () => run(() => activeEditor?.chain().focus().deleteSelection().run()),
        disabled: !ctx.hasSelection
      },
      {
        icon: 'ph-bold ph-link',
        label: 'Include/Append',
        // label: 'Insert from File',
        group: 1.2,
        disabled: !ctx.hasEditor,
        children: [
          {
            icon: 'ph-bold ph-link',
            label: 'Add from document',
            shortcut: 'Ctrl+Alt+D',
            action: () => run(() => GenericFormatingEditorCommands.includeFileFromDocument())
          },
          {
            icon: 'ph-bold ph-link',
            label: 'Include File (Sync)',
            shortcut: 'Ctrl+Alt+I',
            action: () => run(() => GenericFormatingEditorCommands.includeFile())
          },
          {
            icon: 'ph-bold ph-article',
            label: 'Append File (Static)',
            shortcut: 'Ctrl+Alt+A',
            action: () => run(() => GenericFormatingEditorCommands.appendFile())
          },
          {
            icon: 'ph-bold ph-link-simple',
            label: 'Include From Clipboard',
            shortcut: 'Ctrl+Alt+Shift+I',
            action: () => run(() => GenericFormatingEditorCommands.includeFileFromClipboard())
          },
          {
            icon: 'ph-bold ph-clipboard-text',
            label: 'Append From Clipboard',
            shortcut: 'Ctrl+Alt+Shift+A',
            action: () => run(() => GenericFormatingEditorCommands.appendFileFromClipboard())
          }
        ]
      },

      // GROUP 2: TEXT / PARAGRAPH / LIST / HEADING
      {
        icon: 'ph-bold ph-text-align-left',
        label: 'Paragraph',
        group: 2,
        disabled: !ctx.hasEditor,
        children: [
          {
            icon: 'ph-bold ph-text-align-left',
            label: 'Align Left',
            action: () => run(() => GenericFormatingEditorCommands.alignLeft()),
            active: !!activeEditor?.isActive({ textAlign: 'left' }),
            disabled: ctx.inCodeBlock
          },
          {
            icon: 'ph-bold ph-text-align-center',
            label: 'Align Center',
            action: () => run(() => GenericFormatingEditorCommands.alignCenter()),
            active: !!activeEditor?.isActive({ textAlign: 'center' }),
            disabled: ctx.inCodeBlock
          },
          {
            icon: 'ph-bold ph-text-align-right',
            label: 'Align Right',
            action: () => run(() => GenericFormatingEditorCommands.alignRight()),
            active: !!activeEditor?.isActive({ textAlign: 'right' }),
            disabled: ctx.inCodeBlock
          },
          {
            icon: 'ph-bold ph-text-align-justify',
            label: 'Justify',
            action: () => run(() => GenericFormatingEditorCommands.alignJustify()),
            active: !!activeEditor?.isActive({ textAlign: 'justify' }),
            disabled: ctx.inCodeBlock
          },
          {
            icon: 'ph-bold ph-text-indent',
            label: 'Increase Indent',
            action: () => run(() => GenericFormatingEditorCommands.indent()),
            disabled: ctx.inCodeBlock
          },
          {
            icon: 'ph-bold ph-text-outdent',
            label: 'Decrease Indent',
            action: () => run(() => GenericFormatingEditorCommands.outdent()),
            disabled: ctx.inCodeBlock
          }
        ]
      },
      {
        icon: 'ph-bold ph-list-checks',
        label: 'List',
        group: 2,
        hidden: !ctx.inParagraph && !inAnyList,
        children: [
          {
            icon: 'ph-bold ph-list-bullets',
            label: 'Bulleted List',
            action: () => run(() => GenericFormatingEditorCommands.bulletList()),
            active: ctx.inBulletList,
            disabled: ctx.inCodeBlock
          },
          {
            icon: 'ph-bold ph-list-numbers',
            label: 'Numbered List',
            action: () => run(() => GenericFormatingEditorCommands.orderedList()),
            active: ctx.inOrderedList,
            disabled: ctx.inCodeBlock
          },
          {
            icon: 'ph-bold ph-list-checks',
            label: 'Checklist',
            action: () => run(() => GenericFormatingEditorCommands.taskList()),
            active: ctx.inTaskList,
            disabled: ctx.inCodeBlock
          },
          {
            icon: 'ph-bold ph-sliders-horizontal',
            label: 'Bullets and Numbering...',
            action: () => run(() => _$_listDialog.set(ctx.inOrderedList ? 'numbers' : 'bullets'))
          },
          {
            icon: 'ph-bold ph-paint-brush',
            label: 'Format Bullet/Number',
            hidden: !inAnyList,
            children: [
              {
                icon: 'ph-bold ph-text-aa',
                label: 'Match Text Style',
                action: () =>
                  run(() => GenericFormatingEditorCommands.setListMarkerMatchContent(true))
              },
              {
                icon: 'ph-bold ph-paint-brush',
                label: 'Marker Color...',
                action: () =>
                  run(async () => {
                    const color = await openTextInputModal({
                      title: t('Marker color'),
                      message: t('Enter a color (hex or name)'),
                      placeholder: '#2d6cff',
                      confirmText: t('Apply')
                    })
                    if (color) {
                      GenericFormatingEditorCommands.setListMarkerColor(color.toString())
                    }
                  })
              },
              {
                icon: 'ph-bold ph-text-aa',
                label: 'Marker Size...',
                action: () =>
                  run(async () => {
                    const size = await openTextInputModal({
                      title: t('Marker size'),
                      message: t('Enter size (e.g. 14px, 0.9em)'),
                      placeholder: '1em',
                      confirmText: t('Apply')
                    })
                    if (size) {
                      GenericFormatingEditorCommands.setListMarkerSize(size.toString())
                    }
                  })
              },
              {
                icon: 'ph-bold ph-bold',
                label: 'Marker Weight',
                children: [
                  {
                    icon: 'ph-bold ph-bold',
                    label: 'Bold',
                    action: () =>
                      run(() => GenericFormatingEditorCommands.setListMarkerWeight('700'))
                  },
                  {
                    icon: 'ph-bold ph-text-aa',
                    label: 'Normal',
                    action: () =>
                      run(() => GenericFormatingEditorCommands.setListMarkerWeight('400'))
                  }
                ]
              },
              {
                icon: 'ph-bold ph-eraser',
                label: 'Reset Marker Style',
                action: () => run(() => GenericFormatingEditorCommands.clearListMarkerStyle())
              }
            ]
          }
        ]
      },
      {
        icon: 'ph-bold ph-text-h',
        label: 'Heading',
        group: 2,
        hidden: !ctx.inHeading && !ctx.inParagraph,
        children: [
          {
            icon: 'ph-bold ph-text-h-one',
            label: 'Heading 1',
            action: () =>
              run(() => activeEditor?.chain().focus().toggleHeading({ level: 1 }).run()),
            active: ctx.headingLevel === 1,
            disabled: ctx.inCodeBlock
          },
          {
            icon: 'ph-bold ph-text-h-two',
            label: 'Heading 2',
            action: () =>
              run(() => activeEditor?.chain().focus().toggleHeading({ level: 2 }).run()),
            active: ctx.headingLevel === 2,
            disabled: ctx.inCodeBlock
          },
          {
            icon: 'ph-bold ph-text-h-three',
            label: 'Heading 3',
            action: () =>
              run(() => activeEditor?.chain().focus().toggleHeading({ level: 3 }).run()),
            active: ctx.headingLevel === 3,
            disabled: ctx.inCodeBlock
          },
          {
            icon: 'ph-bold ph-text-t',
            label: 'Normal Text',
            action: () => run(() => activeEditor?.chain().focus().setParagraph().run()),
            active: ctx.inParagraph,
            disabled: ctx.inCodeBlock
          },
          {
            icon: 'ph-bold ph-arrow-fat-up',
            label: 'Promote Heading',
            action: () =>
              run(() => {
                if (!ctx.inHeading || !ctx.headingLevel || ctx.headingLevel <= 1) return
                activeEditor
                  ?.chain()
                  .focus()
                  .toggleHeading({ level: ctx.headingLevel - 1 })
                  .run()
              }),
            disabled: !ctx.inHeading || !ctx.headingLevel || ctx.headingLevel <= 1
          },
          {
            icon: 'ph-bold ph-arrow-fat-down',
            label: 'Demote Heading',
            action: () =>
              run(() => {
                if (!ctx.inHeading || !ctx.headingLevel || ctx.headingLevel >= 6) return
                activeEditor
                  ?.chain()
                  .focus()
                  .toggleHeading({ level: ctx.headingLevel + 1 })
                  .run()
              }),
            disabled: !ctx.inHeading || !ctx.headingLevel || ctx.headingLevel >= 6
          }
        ]
      },

      // GROUP 4: LINKS / COMMENTS / INNOVATIVE
      {
        icon: 'ph-bold ph-link',
        label: ctx.inLink ? 'Edit Link' : 'Add Link...',
        shortcut: '⌘K',
        group: 4,
        action: () =>
          run(() => {
            if (ctx.inLink) {
              // open edit flow by reusing insert hyperlink helper from map
              insertLinkAction?.()
              return
            }
            insertLinkAction?.()
          }),
        disabled: !ctx.inLink && !ctx.hasSelection
      },
      {
        icon: 'ph-bold ph-chat-centered-text',
        label: 'New Comment',
        shortcut: '⌘⌥M',
        group: 4,
        action: () => run(() => commentAction?.())
      },
      {
        icon: 'ph-bold ph-arrow-bend-up-left',
        label: 'Reply',
        group: 4,
        action: () => run(replyHere),
        hidden: !isOnComment()
      },
      {
        icon: 'ph-bold ph-check',
        label: 'Accept this change',
        group: 4,
        action: () => run(() => settleHere(true, false)),
        hidden: !isOnChange()
      },
      {
        icon: 'ph-bold ph-x',
        label: 'Reject this change',
        group: 4,
        action: () => run(() => settleHere(false, false)),
        hidden: !isOnChange()
      },
      {
        icon: 'ph-light ph-sparkle text-primary',
        label: 'AI Rewrite Selection',
        shortcut: '⌘J',
        group: 4,
        action: () => run(() => aiAction?.()),
        disabled: !ctx.hasSelection || ctx.inCodeBlock
      },
      {
        icon: 'ph-bold ph-brackets-curly',
        label: 'Convert to Variable',
        group: 4,
        action: () => run(() => variableAction?.()),
        disabled: !ctx.hasSelection
      },
      {
        icon: 'ph-bold ph-lock-key',
        label: 'Protect…',
        group: 4,
        action: () => run(() => openProtection('text')),
        disabled: !ctx.hasSelection
      },
      {
        icon: 'ph-bold ph-eye-slash',
        label: 'Hide the selection',
        group: 4,
        action: () => run(hideSelection),
        disabled: !ctx.hasSelection
      },
      {
        icon: 'ph-bold ph-git-branch',
        label: 'Show it only when…',
        group: 4,
        action: () => run(askCondition),
        disabled: !ctx.hasSelection
      },
      {
        icon: 'ph-bold ph-magnifying-glass',
        label: 'Find / Replace',
        shortcut: '⌘F',
        group: 4,
        action: () => run(() => GenericFormatingEditorCommands.search())
      },
      {
        icon: 'ph-bold ph-translate',
        label: 'Smart Translate',
        group: 4,
        action: () => run(() => resolveComponentAction('TranslateSelect')?.()),
        disabled: !ctx.hasSelection
      }
    ]
  }

  function updateMenuPosition() {
    if (!menuEl) return

    // Create a virtual anchor element representing the mouse coordinates
    const virtualEl = {
      getBoundingClientRect() {
        return {
          width: 0,
          height: 0,
          x: __x,
          y: __y,
          top: __y,
          left: __x,
          right: __x,
          bottom: __y
        }
      }
    }

    computePosition(virtualEl, menuEl, {
      placement: 'bottom-start', // Your default starting strategy position
      middleware: [
        offset(4), // Little buffer clearance spacing away from the mouse pointer tip

        flip({
          // Define fallback strategies when space is highly constrained vertically
          fallbackPlacements: [
            'top-start', // 1st alternative: try top-left first
            'right-start', // 2nd alternative: flip to the right side if height fails entirely
            'left-start', // 3rd alternative: flip to the left side
            'bottom-end' // Final safety net layout
          ],
          boundary: 'clippingAncestors',
          padding: 8 // Keep a small safety margin away from window edges
        }),

        shift({
          padding: 8 // Shift the menu along its axis slightly to stay inside the screen box boundaries
        })
      ]
    }).then(({ x, y }) => {
      if (menuEl) {
        menuEl.style.left = `${x}px`
        menuEl.style.top = `${y}px`
      }
    })
  }

  const close = () => {
    __show = false
  }

  // Svelte Teleport Action
  // This dynamically pulls the element out of its current layout
  // container and drops it right into the body when it mounts.
  function portal(node: HTMLElement) {
    document.body.appendChild(node)
    return {
      destroy() {
        if (node.parentNode) {
          node.parentNode.removeChild(node)
        }
      }
    }
  }

  onMount(() => {
    const activeEditorStore = _$_wysiwygEditorsList.getActive()
    unsubscribeActiveEditor = activeEditorStore.subscribe((entry) => {
      bindEditor(entry?.editor || null)
    })
    bindEditor(get(activeEditorStore)?.editor || null)
  })

  onDestroy(() => {
    unsubscribeActiveEditor?.()
    detachEditorListeners?.()
  })
</script>

<!-- <svelte:window onkeydown={(e) => e.key === 'Escape' && close()} /> -->

<svelte:window
  onkeydowncapture={(e) => {
    // First to hear it: a terminal or an editor keeps the key for itself.
    if (!__show || e.key !== 'Escape') return
    e.preventDefault()
    e.stopPropagation()
    close()
  }}
  onmousedown={(e) => {
    // Close if clicking outside the menu element
    if (__show && menuEl && !menuEl.contains(e.target as Node)) {
      close()
    }
  }}
/>

{#if __show}
  <!-- This wrapper teleports its entire content to document.body -->
  <div use:portal style="display: contents;">
    <div
      class="fixed inset-0 z-[1000] bg-transparent"
      onclick={close}
      oncontextmenu={(e) => {
        // 1. Close the current menu immediately
        close()

        // 2. DO NOT call e.preventDefault() or e.stopPropagation()
        // This allows the right-click to hit the editor underneath, which will trigger the context menu to open again with the correct position and content based on the new click location.
        // e.preventDefault()
        // close()
      }}
    ></div>

    <div
      bind:this={menuEl}
      class="context-menu-root menu-panel fixed z-[1001]"
      data-role="context-menu"
    >
      {#if _quick.length > 0}
        <div class="quick">
          {#each _quick as item (item.label)}
            <button
              type="button"
              disabled={item.disabled}
              class:is-active={item.active}
              title={$_(item.label)}
              aria-label={$_(item.label)}
              onclick={() => {
                item.action?.()
                close()
              }}
            >
              {#if item.iconHtml}
                <span class="menu-icon">{@html item.iconHtml}</span>
              {:else if item.icon}
                <i class={item.icon}></i>
              {/if}
            </button>
          {/each}
        </div>
      {/if}

      <div
        bind:this={scrollEl}
        class="context-menu-scroll"
        onscroll={updateScrollState}
        onmouseenter={updateScrollState}
        role="presentation"
      >
        {#each _items as item, index (`${index} ${item.label}`)}
          {#if index > 0 && item.group !== _items[index - 1].group}
            <div class="menu-line"></div>
          {/if}
          <ContextMenuRow {item} onSelection={close} />
        {/each}
      </div>

      {#if canScrollUp}
        <button
          type="button"
          class="context-menu-scroll-arrow"
          aria-label={$_('Up')}
          style:top="2px"
          onclick={() => scrollMenuBy(-160)}
          onmouseenter={() => scrollMenuBy(-120)}
        >
          <i class="ph-bold ph-caret-up"></i>
        </button>
      {/if}
      {#if canScrollDown}
        <button
          type="button"
          class="context-menu-scroll-arrow"
          aria-label={$_('Down')}
          style:bottom="2px"
          onclick={() => scrollMenuBy(160)}
          onmouseenter={() => scrollMenuBy(120)}
        >
          <i class="ph-bold ph-caret-down"></i>
        </button>
      {/if}
    </div>
  </div>
{/if}

<style>
  .context-menu-root {
    min-width: 216px;
  }
  .quick {
    display: flex;
    gap: 2px;
    padding: 4px;
    border-bottom: 1px solid var(--rb-line);
  }
  .quick button {
    display: grid;
    flex: 1;
    place-items: center;
    height: 28px;
    padding: 0;
    border: 0;
    border-radius: 4px;
    background: none;
    color: inherit;
    font-size: 16px;
  }
  .quick button:hover:enabled {
    background: var(--rb-hover);
  }
  .quick .is-active {
    background: var(--rb-press);
  }
  .quick button:disabled {
    opacity: 0.4;
  }
  .context-menu-scroll {
    max-height: calc(100vh - 80px);
    overflow: hidden auto;
    padding: 4px;
    scrollbar-width: none;
  }
  .context-menu-scroll-arrow {
    position: absolute;
    right: 2px;
    left: 2px;
    z-index: 10;
    height: 18px;
    border: 0;
    border-radius: 4px;
    background: var(--color-base-100);
    color: inherit;
    font-size: 11px;
  }

  @media (max-width: 768px) {
    .context-menu-root {
      min-width: min(86vw, 320px);
      max-width: 92vw;
    }
    .context-menu-scroll {
      max-height: 60vh;
    }
    .context-menu-root :global(.menu-row) {
      min-height: 40px;
    }
  }
</style>
