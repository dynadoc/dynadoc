<!--
  Loads a component the first time it is needed, then keeps it mounted.

  LazyPersistent delays the *render* of its children, but they are still
  imported statically, so their code is fetched and evaluated at launch. The
  modals mounted at the root pulled the whole editor into the home screen that
  way. Here the import itself waits for `__when`.
-->
<script lang="ts">
  import type { Component } from 'svelte'

  interface Props {
    __when: boolean
    __load: () => Promise<{ default: Component }>
  }

  let { __when, __load }: Props = $props()
  let LoadedComponent = $state.raw<Component | null>(null)
  let isLoading = false

  $effect(() => {
    if (!__when || LoadedComponent || isLoading) return
    isLoading = true
    __load()
      .then((module) => {
        LoadedComponent = module.default
      })
      .catch((error) => {
        // Not cached as a failure: closing and reopening tries again.
        console.error('[LazyComponent] failed to load', error)
      })
      .finally(() => {
        isLoading = false
      })
  })
</script>

{#if LoadedComponent}
  <LoadedComponent />
{/if}
