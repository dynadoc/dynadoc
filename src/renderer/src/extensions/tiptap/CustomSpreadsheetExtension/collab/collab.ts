import * as Y from "yjs";
import { HocuspocusProvider } from "@hocuspocus/provider";
import EditorHelpers from "../../../../utils/EditorHelpers";
import Utils from "../../../../utils/Utils";
import Platform from '../../../../libs/platform'
import { nodeApi } from '../../../../utils/shims/node'
import { buildCollabDocId, resolveShareContext } from '../../../../utils/collabUtils'
import { fetchCollabToken } from '../../../../services/collab/tokenService'
import { shareCacheHas, shareCacheReadFile } from '../../../../utils/shareCache'
import { openAlertModal } from '../../../../stores/alertModal.store'

export interface CollaborativeSheet {
    ydoc: Y.Doc
    provider: HocuspocusProvider
    yOps: Y.Array<any>
    ySettings: Y.Map<any>
    destroy: () => void
}

type SheetEntry = {
    ydoc: Y.Doc;
    provider: HocuspocusProvider;
    yOps: Y.Array<any>;
    ySnapshot: Y.Map<any>;
    ySettings: Y.Map<any>;
    refCount: number;
    flushPendingSave: () => Promise<void>;
};

const sheets = new Map<string, SheetEntry>();
const pendingSheets = new Map<string, Promise<SheetEntry>>();

// A sheet writes its data a second after the last change. Saving the document
// packs its folder, so a save must wait for those writes, or a value typed
// just before Ctrl+S is missing from the saved file.
Utils.registerWriteFlusher(async () => {
    await Promise.all([...sheets.values()].map((entry) => entry.flushPendingSave()))
})

// The web build talks to the drive through the bridge's JSON calls, which
// carry text only; binary goes as base64 and comes back through the asset
// route. Desktop and mobile write and read bytes directly.
function isWebDrive(): boolean {
    return (
        Platform.getPlatform() === Platform.SUPPORTED_PLATFORMS.web &&
        typeof nodeApi.fsPromises?.readAssetBlob === 'function'
    )
}

export function extractSettingsFromUpdate(update: Uint8Array) {
    const ydoc = new Y.Doc()
    Y.applyUpdate(ydoc, update)
    const settings = ydoc.getMap('settings').toJSON()
    ydoc.destroy()
    return settings
}

export async function createSheetYjs(filePath: string, parentDoc?: any, userInfo?: { name: string, color: string }) {
    let entry = sheets.get(filePath)

    if (!entry && pendingSheets.has(filePath)) {
        entry = await pendingSheets.get(filePath)!
    }

    if (!entry) {
        const pending = buildSheetEntry(filePath, parentDoc, userInfo)
        pendingSheets.set(filePath, pending)
        try {
            entry = await pending
            sheets.set(filePath, entry)
        } finally {
            pendingSheets.delete(filePath)
        }
    }

    entry.refCount++
    let destroyed = false

    return {
        ...entry,

        destroy() {
            if (!entry || destroyed) return
            destroyed = true
            entry.refCount--
            if (entry.refCount === 0) {
                entry.flushPendingSave()
                entry.provider.destroy()
                entry.ydoc.destroy()
                sheets.delete(filePath)
            }
        },
    }
}

async function buildSheetEntry(filePath: string, parentDoc?: any, userInfo?: { name: string, color: string }): Promise<SheetEntry> {
        const ydoc = new Y.Doc()
        
        const collabDocId = await buildCollabDocId(parentDoc, filePath)
        const share = resolveShareContext(parentDoc)

        const provider = new HocuspocusProvider({
            url: (window as any).DYNADOC_WS_URL || 'wss://api.dynadoc.dashmake.com/ws', // Fallback to production if not set
            name: collabDocId,
            document: ydoc,
            connect: false, // Wait for token
            onAuthenticationFailed: () => {
                console.warn('[Spreadsheet] Collab authentication failed — operating offline')
                provider.disconnect()
            }
        })

        // Fetch token and connect
        const username = userInfo?.name || 'Anonymous'
        const color = userInfo?.color || '#000000'

        const tokenTimeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000))
        Promise.race([
            fetchCollabToken({ docId: collabDocId, username, color, share: share || undefined }),
            tokenTimeout
        ]).then(res => {
            if (res?.token) {
                provider.setConfiguration({ token: res.token })
                provider.connect()
            }
        }).catch(err => {
            console.warn('[Spreadsheet] Collab token fetch failed:', err)
        })
        //     username,
        //     color,
        //     share: share || undefined
        // }).then(res => {
        //     if (res?.token) {
        //         provider.setConfiguration({ token: res.token })
        //         provider.connect()
        //     }
        // })

        const toUint8Array = (value: any): Uint8Array | null => {
            if (value == null) return null
            if (value instanceof Uint8Array) return value
            const anyBuffer: any = Buffer as any
            if (anyBuffer?.isBuffer?.(value)) return new Uint8Array(value)
            if (value instanceof ArrayBuffer) return new Uint8Array(value)
            if (Array.isArray(value)) return new Uint8Array(value)
            if (typeof value === 'string') {
                try {
                    return new Uint8Array(Buffer.from(value, 'base64'))
                } catch {
                    try {
                        return new Uint8Array(Buffer.from(value))
                    } catch {
                        return null
                    }
                }
            }
            return null
        }

        // Set when the sheet's file exists but could not be read. The grid then
        // shows nothing of it, so nothing may be written over it either: an
        // empty workbook would replace the stored one on the first edit.
        let loadFailed = false

        // The stored bytes, null when there is no file yet. Throws when the
        // file exists but its bytes could not be had.
        const readStoredBytes = async (): Promise<unknown> => {
            if (filePath.startsWith('share-cache/')) {
                return shareCacheHas(filePath) ? shareCacheReadFile(filePath) : null
            }
            const exists = await nodeApi.fsPromises?.exists?.(filePath) || nodeApi.fs?.existsSync?.(filePath)
            if (!exists) return null
            if (isWebDrive()) {
                // The web bridge answers fs:readFile as UTF-8 text, which
                // mangles the binary Yjs update; read the bytes.
                const asset = await nodeApi.fsPromises.readAssetBlob(filePath)
                if (!asset?.blob) throw new Error('the sheet file exists but no bytes came back')
                try {
                    return new Uint8Array(await asset.blob.arrayBuffer())
                } finally {
                    if (asset.url) URL.revokeObjectURL(asset.url)
                }
            }
            const raw = await nodeApi.fsPromises?.readFile?.(filePath) || nodeApi.fs?.readFileSync?.(filePath)
            if (raw == null) throw new Error('the sheet file exists but could not be read')
            return raw
        }

        const loadPersisted = async (): Promise<void> => {
            let raw: unknown = null
            for (let attempt = 1; attempt <= 2; attempt++) {
                try {
                    raw = await readStoredBytes()
                    loadFailed = false
                    break
                } catch (err) {
                    loadFailed = true
                    console.warn(`[Spreadsheet] Failed to load the sheet (attempt ${attempt})`, filePath, err)
                }
            }
            if (loadFailed) {
                void openAlertModal({
                    title: 'Spreadsheet not loaded',
                    message:
                        'This spreadsheet could not be read, so it is shown empty. Changes made now will not be saved, and the stored spreadsheet is left as it is. Reopen the document to try again.'
                })
                return
            }
            if (!raw) return

            const update = toUint8Array(raw)
            if (update && update.length > 0) {
                try {
                    Y.applyUpdate(ydoc, update)
                } catch (err) {
                    console.warn('[Spreadsheet] Persisted Yjs update is corrupt, starting fresh', err)
                }
            }
        }

        // Load the persisted state BEFORE callers read the snapshot map,
        // otherwise the sheet renders empty on reopen and the stale empty
        // state can overwrite the file.
        await loadPersisted()

        const ySnapshot = ydoc.getMap('snapshot')
        const yOps = ydoc.getArray('fortune_ops')
        const ySettings = ydoc.getMap('settings')

        let saveTimer: any = null

        const persistNow = async (): Promise<void> => {
            if (loadFailed) {
                throw new Error('the sheet could not be loaded; its file is left untouched')
            }
            const update = Y.encodeStateAsUpdate(ydoc)
            if (window?.api?.spreadsheetAtomicWrite) {
                await window.api.spreadsheetAtomicWrite({ path: filePath, data: Buffer.from(update) })
            } else if (nodeApi.fs && nodeApi.path) {
                // Base64 on the web, whose bridge calls carry text only
                // (dynadoc#155); bytes elsewhere.
                await EditorHelpers.writeBinaryFileEnsuringDirAsync(filePath, update)
            }
        }

        // Autosave failures are told once they repeat; an explicit save
        // (Ctrl+S flushes this) tells the user right away.
        let failedAutosaves = 0
        const reportFailure = (err: unknown): Promise<void> =>
            openAlertModal({
                title: 'Spreadsheet not saved',
                message: `The spreadsheet could not be saved: ${err instanceof Error ? err.message : String(err)}. Your changes are still on screen; try saving again.`
            })

        ydoc.on('update', () => {
            if (saveTimer) clearTimeout(saveTimer)
            saveTimer = setTimeout(() => {
                persistNow()
                    .then(() => {
                        failedAutosaves = 0
                    })
                    .catch((err) => {
                        failedAutosaves += 1
                        console.warn('[Spreadsheet] Failed to persist sheet', err)
                        if (failedAutosaves === 2) void reportFailure(err)
                    })
            }, 1000)
        })

        return {
            ydoc,
            provider,
            ySnapshot,
            yOps,
            ySettings,
            refCount: 0,
            flushPendingSave: async () => {
                if (!saveTimer) return
                clearTimeout(saveTimer)
                saveTimer = null
                await persistNow()
                    .then(() => {
                        failedAutosaves = 0
                    })
                    .catch(async (err) => {
                        console.warn('[Spreadsheet] Failed to persist sheet', err)
                        await reportFailure(err)
                    })
            }
        }
}
