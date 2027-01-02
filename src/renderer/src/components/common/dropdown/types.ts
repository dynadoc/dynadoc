export type DropdownItem = {
  __id?: string
  __label?: string
  __description?: string
  __detail?: string
  __icon?: string
  __keybinding?: string
  __active?: boolean | (() => boolean)
  __disabled?: boolean | (() => boolean)
  __tooltip?: string
  __type?: 'item' | 'separator' | 'header'
  __children?: DropdownItem[]
  __onClick?: () => void
}
