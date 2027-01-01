<script lang="ts">
  import CodeEditorCore from './CodeEditorCore.svelte'

  interface Props {
    __value?: string
    __language?: string | null
    __src?: string | null
    __editable?: boolean
    __options?: Record<string, any>
    __onSave?: Record<string, any>
  }

  let {
    __value = '',
    __language = null,
    __src = null,
    __editable = true,
    __options = {},
    __onSave = {}
  }: Props = $props()
</script>

<CodeEditorCore
  {__value}
  {__language}
  {__src}
  {__editable}
  {__options}
  __showToolbar={true}
  __showStatusBar={true}
  __height="400px"
  __guarded={true}
/>
