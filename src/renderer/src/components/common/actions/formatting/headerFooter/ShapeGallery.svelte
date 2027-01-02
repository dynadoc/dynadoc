<script lang="ts">
  /** The shapes that a header or footer can have. */
  import ShapeGallery from '../../../../../extensions/tiptap/CustomShapeExtension/components/ShapeGallery.svelte'
  import { addShape } from './headerFooterActions'

  let { __closeContextMenu = () => {} }: { __closeContextMenu?: () => void } = $props()
</script>

<ShapeGallery
  {__closeContextMenu}
  __isHidden={(kind) => !!kind.freehand || !!kind.isTextBox}
  __onPick={addShape}
/>
