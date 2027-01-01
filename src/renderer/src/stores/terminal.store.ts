/**
 * Copyright (C) 2025 Dashmake Inc.
 *
 * This file is part of DDoc Office.
 *
 * DDoc Office is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * DDoc Office is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with DDoc Office.  If not, see <https://www.gnu.org/licenses/>.
 */

// What the rest of the application needs to ask of the terminal panel. The
// panel and xterm are loaded only when the panel is shown, so nothing here
// may import them.

import { writable } from 'svelte/store'
import Platform from '../libs/platform'
import { _$_terminalVisible } from './common.store'

export type TerminalRequest = {
  /** A folder, or a file whose folder is meant. */
  folder?: string
  /** Put at the prompt, for the user to read and run. Never run by itself. */
  text?: string
}

export const isTerminalAvailable = Platform.getPlatform() === Platform.SUPPORTED_PLATFORMS.desktop

/** Waiting for the panel, which takes them as soon as it is there. */
export const _$_terminalRequests = writable<TerminalRequest[]>([])

/** Shows the panel, with a new terminal in `folder` when one is given. */
export function openTerminal(request: TerminalRequest = {}): boolean {
  if (!isTerminalAvailable) return false
  if (request.folder || request.text) {
    _$_terminalRequests.update((list) => [...list, request])
  }
  _$_terminalVisible.set(true)
  return true
}
