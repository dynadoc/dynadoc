// Names only. They live apart from componentRegistry because that file imports
// Fluent UI, antd and MUI in full, and the extensions need nothing but these.

export type FormComponentFrameWork = 'svelte' | 'react' | 'vue'
export const FormComponentFrameWorks = {
  svelte: 'svelte',
  react: 'react',
  vue: 'vue'
}

// export type FormComponentPack =
//     'fluent' | 'antd' | 'mui'
export const FormComponentPacks = {
  fluent: 'fluent',
  antd: 'antd',
  mui: 'mui'
}
export const FormComponentNames = {
  // Button: 'Button'
  Button: 'Button',
  TextField: 'TextField',
  Checkbox: 'Checkbox',
  RadioGroup: 'RadioGroup',
  Select: 'Select',
  DatePicker: 'DatePicker',
  Slider: 'Slider',
  Switch: 'Switch'
}
