// Entry point for the stub bridge and tests/smoke, which bundle it with esbuild.
// The main process imports the modules directly.
export { createTextMatcher } from '../../renderer/src/shared/textMatch'
export * from './htmlText'
export * from './fileSearch'
