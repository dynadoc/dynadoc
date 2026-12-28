# Past proposal 1: SQLite file format (not approved)

> **Not approved, 2026-12-28.** Replaced by [FILE_FORMAT_PROPOSAL.md](FILE_FORMAT_PROPOSAL.md). Kept for the record.
>
> **Why:**
>
> 1. **Other apps could not read it easily.** They would need an SQLite library and our table definitions. A `.docx` or `.odt` is a ZIP of documented parts, which nearly every language can read.
> 2. **Changes to the database structure could break compatibility.** Tables, columns and indexes would be part of the public file format, so each change would risk breaking older apps or need a conversion of users' files.
> 3. **It would be harder to accept as an open standard.** Organisations already know "ZIP with documented parts".
>
> **Still valid here:** the goals: IDs, small parts, fast saves, protected parts.

## The proposal, shortened

Written on 2026-12-28 from commit `0915e758`, before the fixes of #230. "v1" is today's format, "v2" is what was proposed here. The detailed study of v1 is left out.

## 1. Summary

**Today.** An `.xddoc` is a ZIP of the document's folder. An `.sddoc` is a sealed version made by a closed-source component. The idea is simple and easy to inspect, but the format has no version, no list of contents, no integrity check and no stable references. Every save rewrites the whole document.

**Recommendation**

- Move to a v2 where a document is **one SQLite file made of small parts**, each with a permanent ID, loaded only when needed and encrypted separately when protected.
- Keep reading v1 files forever.

A new format alone will not make thousands of pages fast. The editor must also stop loading the whole text at once (phase 3).

## 2. Why change

Today's format has no version number, uses paths as links, and packs the whole document again at each save.

### Performance

| Case                                                                                   | Result today           |
| -------------------------------------------------------------------------------------- | ---------------------- |
| Save after changing one word: 1,000 files + 20 images (40 MB)                          | 1.8 s                  |
| Save after changing one word: 5,000 files + 100 images (201 MB)                        | 9.7 s                  |
| Unpack that 201 MB document                                                            | 3.3 s                  |
| Open a text of 500 paragraphs (about 43 pages), including about 1 s of launch hand-off | 11.5 s                 |
| Type one character in it                                                               | about 55 ms            |
| Open a text of 5,000 paragraphs (about 430 pages)                                      | not open after 4.5 min |

The first three rows come from the file format. The last three come mostly from the editor, which builds every page at once.

## 3. What v2 must do

| Intended feature                            | What the format must provide                                        |
| ------------------------------------------- | ------------------------------------------------------------------- |
| Many files, folders and sub-sub-files       | A tree with permanent IDs and no depth limit                        |
| Sheet, slide or design inside a text        | A link by ID to another item of the same document                   |
| Variables at several levels                 | ID, scope, type and a saved copy of outside values                  |
| Sharing a file, paragraph, sentence or word | A separately stored and encrypted part for each shared piece        |
| Real blurring                               | The hidden content is absent or encrypted for people without access |
| Collaboration and offline work              | Mergeable changes per item, independent of its name                 |
| Versions, comments, review, translations    | Records attached to block IDs                                       |
| Thousands of pages                          | Load and save only what is used                                     |
| Long-term stability                         | Version, required features, integrity checks, public specification  |

## 4. Container: options compared

Test data: 5,000 text parts + 100 images of 2 MB (219 MB). This is a synthetic test outside the app, so it shows the order of magnitude, not final timings.

|                                    | Current ZIP              | Improved ZIP | **SQLite file**                   |
| ---------------------------------- | ------------------------ | ------------ | --------------------------------- |
| Save one change                    | 9.7 s (app code, 201 MB) | 0.8 s        | **0.012 s**                       |
| Open the list + one part           | must unpack everything   | 0.03 s       | **0.014 s**                       |
| Save time grows with document size | yes                      | yes          | **no**                            |
| Crash during a save                | safe (temporary file)    | safe         | **safe (transaction)**            |
| Inspect with common tools          | any ZIP tool             | any ZIP tool | SQLite tools                      |
| Web                                | simple                   | simple       | needs a server API or WebAssembly |
| New dependency on desktop          | none                     | none         | none: included in our Electron 42 |

**Recommendation: SQLite**, with a ZIP export for inspection and archiving. An improved ZIP is a valid fallback: it solves most of the save time, but still rewrites the whole file and makes versions, search by ID and partial encryption harder to do safely.

The model in section 5 does not depend on this choice, so it can be reviewed separately.

## 5. Proposed v2

### 5.1 Structure

```text
report.xddoc                 one file
├─ meta          format version, document ID, required features
├─ node          the tree: folders, texts, sheets, slides, designs, media
├─ chunk         ordered pieces of a long text, sheet or presentation
├─ part          the content itself: compressed, hashed, encrypted if protected
├─ block_index   which chunk holds each block
├─ variable      ID, name, scope, type, value, source
├─ translation   block ID + language + hash of the source text
├─ annotation    comments, suggestions, review marks
├─ change        collaboration changes not yet merged
├─ version       named and automatic versions
├─ policy        document rules: review, export, expiry
└─ key_grant     who can decrypt which parts
```

Core tables, simplified:

```sql
node (id, parent_id, kind, name, sort_key, attrs)
chunk(id, node_id, sort_key, part_id)
part (id, revision, media_type, codec, sha256, key_id, data)
```

### 5.2 Rules

1. **IDs, never paths.** Links use `node:<id>` or `block:<id>`. Renaming or moving breaks nothing. Absolute paths are refused on save.
2. **Small parts.** A long text is split into chunks of about 200 blocks, a sheet into groups of rows, a presentation into slides. Large media is split too.
3. **Structured text.** Text is stored as the editor's JSON with a schema version. HTML becomes an import and export format.
4. **Shared media stored once**, and already compressed media is not compressed again.
5. **Only known content is saved.** Hidden system files, `.git` and share passwords cannot enter.
6. **Names are data.** Case differences, empty folders and special characters are preserved. Two items with the same name in one folder are refused, ignoring case.
7. **Unknown optional data is preserved.** If a _required_ feature is unknown, the document is refused, or opened read-only when safe, with a clear message.

### 5.3 Files inside files

A text contains an `embed` block with the target ID and display options (size, visible range, slide number). An embedded sheet is a normal item in the tree, so it can also be opened alone, reused elsewhere, or contain its own children. The app refuses loops.

### 5.4 Variables

- Scopes: block, file, folder, document, then workspace or user. The nearest one wins.
- A text refers to the variable's **ID**. Renaming it changes one record.
- Values from outside the document keep a **saved copy** with its source and date, so a shared document still displays correctly.
- Secret values are stored as protected parts.
- Rich-text values use the same structured format as text, never raw HTML.

### 5.5 Saving, crashes and versions

- Edits go to a working copy in the app's private folder. **Save** copies only changed parts to the user's file, in one transaction.
- After a crash, the user is offered the working copy. It never silently replaces either side.
- A version is a **complete list of part revisions**. Unchanged parts are shared between versions, so each is small and always restorable.
- Restoring creates a new version first, so it can be undone.
- Each part has a hash. If one is damaged, the rest still opens and the damaged item is named.

### 5.6 Collaboration, review and translations

- The room is `document ID + node ID`, independent of names and paths.
- Yjs changes are saved per item and regularly merged to limit growth.
- Comments point to a block ID and a position that follows edits. They no longer live inside the text.
- Translations are stored per block with the source's hash. When the source changes, only that block is marked "to review".

### 5.7 Sharing and blurring a part

Protecting a word, sentence, paragraph or file moves its content to a **separate encrypted part**. The text keeps only a placeholder:

```json
{ "type": "protected", "part": "p_7f3…", "display": "blur", "size": "medium" }
```

- People without access receive the placeholder, not the text or its exact length.
- Rich content is preserved: formatting, images, tables and variables.
- The interface offers two clearly named choices: **Visual blur** (presentation only, not secure) and **Protected** (encrypted).
- When content becomes protected, its older plain copies are removed from versions, pending changes and free space in that file. Copies already sent elsewhere cannot be removed.
- "Share this part" creates a small document holding only that selection and what it needs, or a link served by the platform.

**Limits to state honestly.** Someone who can read content can copy it. Removing access protects future versions, not what a person already opened. Expiry and read limits are reliable only when a server controls the key. In an offline `.xddoc` they are reminders and must never delete the user's original.

### 5.8 Sealed documents (`.sddoc`)

Same container, with every part encrypted, including names, tree and variables. Only the version, document ID, key information, and the number and sizes of parts stay visible.

| Need                                  | Proposal                                                 |
| ------------------------------------- | -------------------------------------------------------- |
| Content                               | AES-256-GCM, a new key for each part revision            |
| Against swapping parts                | Document ID, part ID and revision are bound to each part |
| Against tampering or partial rollback | Signed list of all parts                                 |
| Sharing keys                          | HPKE (RFC 9180), one grant per person or group           |
| Password                              | Argon2id, with parameters stored in the file             |
| Future changes                        | Algorithm identifiers, so new ones can be added          |

The existing server can remain the key service. The **format itself should be public**, with an optional recovery key so an organisation can open its archives without the service. A security specialist should review this part before release.

### 5.9 Opening a file safely

1. Check type, version, required features and size limits before loading content.
2. Accept only the expected database structure; refuse triggers, views and extra code. Open it in an isolated process.
3. Validate text against the schema. Clean any imported HTML with one shared function.
4. Never run a document's code, delete a file or contact a server because the document asks for it.
5. If security settings are missing or unreadable, **refuse or open read-only**. Never fall back to "no protection".

### 5.10 Web

The server stores the same file and exposes "list", "read parts" and "save changed parts". The browser loads only what is visible. Desktop and web share one format library and one set of test files.

## 6. Targets

| Measure                                           | Target                              |
| ------------------------------------------------- | ----------------------------------- |
| Save one change, any document size                | under 100 ms                        |
| First page visible, 5,000-page document           | under 2 s                           |
| Typing                                            | under 16 ms per character           |
| Tree of 10,000 items                              | under 300 ms                        |
| Editor memory for a long document                 | depends on visible pages, not total |
| Forced stop during a save (1,000 automated tries) | no loss of saved data               |

These are goals to be tested in each phase, not results.

## 7. Moving from v1

- v2 keeps the `.xddoc` and `.sddoc` extensions. The app recognises the version from the content.
- v1 stays readable forever. Opening never converts.
- The first save in v2 asks once, and keeps the original as `name.v1-backup.xddoc`.
- "Export as v1" remains during the transition and lists what v1 cannot hold.
- v1 blurred text is shown as **not protected**, and the user is asked what to do.
- Absolute paths are converted to IDs when the target is found. Others are listed, never dropped silently.
- An update that recognises v2 and shows a clear message ships **before** any app writes v2.

## 8. Plan

| Phase                            | Content                                                              | Done when                                        |
| -------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------ |
| **1. Specification and library** | Public spec, reader/writer, sample files, v1 converter, v2 detection | Every sample converts with nothing lost silently |
| **2. v2 on desktop, optional**   | Tree, IDs, embeds, variables, versions, fast save                    | Save and crash targets met                       |
| **3. Long documents**            | Editor loads and draws visible chunks only                           | 5,000-page target met                            |
| **4. Protection and sharing**    | Protected parts, `.sddoc` v2, partial sharing                        | Outside security review passed                   |
| **5. Web and collaboration**     | Parts API, rooms by ID, saved changes                                | Same tests pass on web and desktop               |
| **6. v2 by default**             | After a period of optional use                                       | No open data-loss bug                            |

## 9. Decisions needed

| #   | Question                                                            | Recommendation         |
| --- | ------------------------------------------------------------------- | ---------------------- |
| 1   | SQLite or improved ZIP?                                             | SQLite                 |
| 2   | Publish the `.sddoc` format, while keeping the key service private? | Yes                    |
| 3   | May an expired offline document delete the user's file?             | No: block or warn only |
| 4   | Keep "Visual blur" as an option?                                    | Yes, clearly labelled  |
| 5   | Should v2 keep the same extensions?                                 | Yes                    |

## 10. Not verified

- `.sddoc` was studied from the code and documentation only. No sealed file was created, because that needs the closed component and a licence.
- The web version was not tested.
- SQLite was measured with test data, not inside Dynadoc.
