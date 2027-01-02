<script lang="ts">
  /** Gives another form to the selected shapes. */
  import { changePreset, selectedShapes } from '../shapeActions'
  import { isLinePreset } from '../geometry/catalogue'
  import ShapeGallery from './ShapeGallery.svelte'

  let { __closeContextMenu = () => {} }: { __closeContextMenu?: () => void } = $props()
  const isLine = selectedShapes().some(({ shape }) => !shape.path && isLinePreset(shape.preset))
</script>

<ShapeGallery
  {__closeContextMenu}
  __isHidden={(kind) => !!kind.freehand || !!kind.isTextBox || !!kind.isLine !== isLine}
  __onPick={(kind) => changePreset(kind.preset)}
/>
