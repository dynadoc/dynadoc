# Dynadoc file format: proposal 2, an open ZIP with a fast working copy

Status: **draft for review, not implemented**. Date: 2026-12-28, updated 2026-12-29. Covers `.xddoc` (open) and `.sddoc` (sealed).

Replaces [proposal 1, SQLite](FILE_FORMAT_PROPOSAL_1_SQLITE_NOT_APPROVED.md), which was not approved. For a short comparison with today's format, read [FILE_FORMAT_COMPARISON.md](FILE_FORMAT_COMPARISON.md) first.

## 1. Summary

- **`.xddoc` stays a ZIP**, like `.docx`, `.odt` and `.epub`: texts in small HTML files, data in JSON, and images. It can still be edited as code.
- **`.sddoc` is the same ZIP with every part encrypted.** Its structure is public, its content is not. Any authorised app can open it.
- **Speed comes from a private SQLite working copy** on the computer, where each change is saved in about a millisecond. The user's file is always a clean, ordinary ZIP.
- **No database structure is ever part of the format**, so an internal change in Dynadoc cannot make an old document unreadable.

| What SQLite offered              | How this proposal provides it                                                                | Same level?                                                |
| -------------------------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Save only what changed           | Each change goes to the working copy at once. **Save** then writes the ZIP in the background | Yes while editing. Save itself is slower: 0.4 s for 222 MB |
| Open one part without the rest   | The ZIP index gives the position of every part                                               | Yes                                                        |
| Safe after a crash               | The working copy keeps every change. The user's file is replaced in one step                 | Yes                                                        |
| Compact versions                 | A version is a list of parts. Unchanged parts are stored once                                | Yes                                                        |
| Fast search                      | A local index on the computer, rebuilt from the document when needed                         | Yes, after the first opening                               |
| Encrypt one part                 | Each protected part is its own encrypted file in the ZIP                                     | Yes                                                        |
| Several writers in the same file | No. Collaboration goes through the server, as today                                          | **No**                                                     |
| Reading by other apps            | Any ZIP library, a browser for the texts, and a JSON library for the data                    | **Better**                                                 |
| Web: load only what is visible   | The browser asks the server for parts of the file (HTTP range requests)                      | **Simpler**                                                |

## 2. Options compared

| Option                                      | For                                            | Against                                                          | Verdict            |
| ------------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------- | ------------------ |
| **Clean ZIP + private SQLite working copy** | Open, readable everywhere, edits saved at once | Save writes the whole file, in the background                    | **Recommended**    |
| ZIP with changes added at its end           | Saves in about 6 ms                            | Some tools show the **old text** (tested, section 3)             | No                 |
| SQLite file given to the user               | Fastest saves, proven transactions             | Harder for other apps, database structure becomes the format     | Not approved       |
| SQLite inside a ZIP                         | Looks open                                     | As hard to read as SQLite, and rewritten in full like a ZIP      | No                 |
| Office packaging rules (OPC) on top of ZIP  | Existing Microsoft libraries                   | XML link files for every part, heavier, little gain for our data | No, see decision 2 |
| Our own binary format                       | Could be the fastest                           | Nobody else can read it: the old `.doc` problem                  | No                 |

## 3. Measurements

Same test data as proposal 1: 5,000 text parts and 100 images of 2 MB. Measured outside the app with a small test program, on a computer that was also running other programs. They show the order of magnitude, not final timings.

| 222 MB document                          | This proposal                 | SQLite as the user's file |
| ---------------------------------------- | ----------------------------- | ------------------------- |
| Save one change while editing            | 1 ms (worst 2), in SQLite     | 1 ms (worst 2)            |
| Write the user's file on Save            | 390 ms (worst 440)            | not needed                |
| Open the list of parts and read one part | 6 ms (worst 13), from the ZIP | 4 ms (worst 8)            |

Today, saving a 201 MB document takes 9.7 s in the app's own code (proposal 1).

The visible cost is Save on a large document, which runs in the background.

**A faster idea that was tested and rejected.** Changes can also be added at the end of the user's own ZIP, so Save would take 6 ms. The result opened correctly in `unzip`, Python and two JavaScript libraries. But macOS's own `ditto` tool extracted the **old text** in all six parts checked, without any warning. A save cut in the middle was also refused by `unzip`. An open format cannot depend on which tool reads it, so this method is not used. The same document saved cleanly was read correctly by `ditto` and `unzip`.

## 4. Inside an `.xddoc`

```text
report.xddoc
├─ mimetype                  application/vnd.dynadoc.document+zip (first, uncompressed)
├─ manifest.json             format version, document ID, required features
├─ tree.json                 folders, texts, sheets, slides, designs: ID, name, order
├─ content/<item ID>/
│  ├─ item.json              type, settings, ordered list of its pieces with their hashes
│  ├─ <piece ID>.html        a text: about 200 blocks, or one slide
│  └─ <piece ID>.json        a sheet: a group of rows
├─ code/                     the author's own CSS and JavaScript
├─ media/<hash>.png          each image once, not compressed again
├─ data/                     variables, translations, comments, suggestions
├─ security/policy.json      review, export and expiry rules
├─ protected/<part ID>.bin   encrypted passages, see section 7
├─ history/                  versions, and the older pieces they need
├─ changes/                  collaboration changes not yet merged
├─ preview/                  thumbnail
└─ ext/<app name>/           data of other apps, always preserved
```

`manifest.json`:

```json
{
  "format": "dynadoc",
  "version": "2.0",
  "id": "0b7c…",
  "requires": ["text/1", "sheet/1"],
  "uses": ["comments/1"],
  "main": "n_12ab",
  "savedBy": "Dynadoc 2.0.0"
}
```

Rules:

1. **IDs, never paths of the computer.** Links look like `item:n_12ab` or `block:b_77`. Renaming or moving breaks nothing.
2. **Only common ZIP features:** stored or deflate, UTF-8 names, no ZIP encryption, no split archives. These follow the ISO profile for document files (ISO/IEC 21320-1). The exact wording must be checked against the standard during phase 1.
3. **HTML for texts, JSON for data.** Sheets, variables, comments and settings are JSON. Protected text is never in the HTML.
4. **Only known parts are saved.** Hidden files, `.git`, share passwords and local paths cannot enter.
5. **Every part has a hash.** A damaged part is named, and the rest still opens.

### Editing a document as code

Developers can change a Dynadoc document by writing code today. This stays possible, which is why texts are HTML:

```html
<h2 id="b_76">Results</h2>
<p id="b_77">Sales grew by <span data-var="growth">12%</span>.</p>
<my-chart id="b_78" data-source="item:n_34cd"></my-chart>
```

- **In Dynadoc**, the code view shows a text as one page, even though it is saved in several small files.
- **Outside Dynadoc**, any editor or script can change the files, for example VS Code.
- **Each block has a permanent `id`.** Comments, links and collaboration use it. If code adds a block without one, Dynadoc gives it one.
- **Custom tags, classes and `data-` attributes are kept**, even when the visual editor cannot display them. The editor must be built and tested for this.
- **CSS and JavaScript live in `code/`.** Scripts never run on opening. They run only if the user allows it, in an isolated area without access to files or to the account.
- **A file changed outside Dynadoc is accepted.** Its hash no longer matches, but the ZIP's own checksum shows that it is not damaged. Dynadoc checks and cleans the content, then updates the hash. In a sealed document, a wrong hash is always refused.

The cost: HTML can be written in many ways, so it is harder to check and merge than JSON. The list of allowed tags and the block `id` keep this under control.

### What another app can do

| Effort            | Result                                                                              |
| ----------------- | ----------------------------------------------------------------------------------- |
| Unzip only        | Read the texts in a browser, get the images                                         |
| ZIP + HTML + JSON | Read and search all texts, sheets, variables and comments                           |
| Our free library  | Read and write safely, with unknown parts preserved                                 |
| Word, LibreOffice | Not directly. Export to `.docx`, `.odt` or PDF, or use an extension, see section 11 |

A file format is only open when others can implement it. The specification, JSON schemas, sample files and a small reader library are therefore part of the work, not an extra.

## 5. Fast and safe saves

**While editing.** Each change is written within moments to a small SQLite database in the app's private folder. It holds the same pieces as the document, each in one transaction. For a sealed document, the pieces are encrypted before they are stored. A crash loses at most the last moments, whatever the size of the document.

**On Save, closing or sharing.** Dynadoc writes a complete new ZIP beside the user's file, checks it, then replaces the old one in one step. Unchanged parts are copied as they are, without compressing them again. The user can keep typing during this.

What this guarantees:

- The user's file is always complete: either the previous save or the new one.
- It never contains text that was replaced or deleted, except in versions the user kept.
- Every ZIP tool reads the same content.

If the file was changed by someone else since it was opened, Dynadoc keeps both and asks. It never overwrites silently.

**Limits:**

- Save needs free disk space for a second copy of the document.
- Save time grows with size: about 2 s for 1 GB if it grows evenly (estimate, not measured).
- Cloud folders (Drive, OneDrive, Dropbox) may upload the whole file after each save.

## 6. Never breaking old documents

This answers the concern about structure changes. These rules are part of the specification:

1. **Fields and parts can be added, never renamed, removed or given a new meaning.** A new meaning needs a new name.
2. **Unknown parts and fields are preserved** when an older app saves the document.
3. **`requires` lists what an app must understand.** If something is missing, the app opens the document read-only or explains that an update is needed. It never guesses.
4. **Old versions are upgraded in memory**, by small steps (2.0 → 2.1 → 3.0). Opening never changes the user's file.
5. **Each released version leaves sample files.** Every later version of Dynadoc must open all of them in the automatic tests.
6. **Nothing calculated is part of the format.** Search indexes, page counts and thumbnails can always be deleted and rebuilt.
7. **The local database is private and simple.** The pieces not yet saved are in one small table (document, part, revision, data) that is not expected to change, and its content follows rules 1 to 4. The search index is separate: if its structure changes, it is deleted and rebuilt from the document. An app update never touches the database before unsaved pieces have been read from it.

To be fair to SQLite: a careful team can also evolve a database safely. The difference is that here the public format has no tables to evolve.

## 7. Protected passages in an `.xddoc`

A protected word, sentence, image or file leaves the text. A placeholder remains:

```html
<span data-protected="p_7f3a" data-display="blur" data-size="medium"></span>
```

The content is encrypted in `protected/p_7f3a.bin`, with the method of section 8. Other apps see that something is hidden, not what it is. **Visual blur** stays available, clearly labelled as not secure.

## 8. Inside an `.sddoc`

```text
contract.sddoc
├─ mimetype                  application/vnd.dynadoc.sealed+zip
├─ manifest.json             version, document ID, encryption method (readable)
├─ keys.json                 one encrypted key per person, group or password
├─ catalog.bin               encrypted: tree, names, list of parts with their hashes
├─ sealed/<random ID>.bin    encrypted: one part each
└─ preview/index.html        "This document is sealed", no content
```

It is the same document as an `.xddoc`: once opened, `catalog.bin` gives the parts of section 4. One reader handles both.

| Need                               | Method                                                               |
| ---------------------------------- | -------------------------------------------------------------------- |
| Encrypt content                    | AES-256-GCM, each part separately, after compression                 |
| Keys                               | A new random key for each saved part, kept in the encrypted catalog  |
| Give access to a person or group   | HPKE (RFC 9180) in `keys.json`                                       |
| Open with a password               | Argon2id, settings stored in the file                                |
| Prevent swapped parts              | Document ID, part ID and revision are bound to each part             |
| Detect changes                     | The catalog lists the hash of every part and is signed by the author |
| Change the method later            | Every method has an identifier in the manifest                       |
| Recover an organisation's archives | Optional recovery key                                                |

**Why not encrypt the whole ZIP as one block?** It is simpler and hides more, but every opening and save would process the whole document, and one page could not be loaded alone on the web.

**What stays visible:** that it is a sealed Dynadoc document, its ID, the number of people with access, and the number and approximate size of parts. Sizes are rounded up to reveal less.

**What it cannot do:**

- Prevent someone who can read a document from copying it.
- Take access back from a copy already opened. Removing a person changes the keys for later saves.
- Detect, without a server, that someone put back an older complete copy of the file.
- Enforce expiry or a number of readings offline. Those need a server that holds the key. A document must never delete the user's file.

The key service can stay private and paid. The format should be public, otherwise `.sddoc` would have the problem you want to avoid. A security specialist must review this section before release.

## 9. Opening a file safely

1. Check the type, version, required features and size limits first.
2. Refuse duplicate names, names that differ only by case, absolute paths, `..` and links.
3. Limit the unpacked size of each part and of the whole document.
4. Check JSON against its schema. Clean HTML with one shared function, using a published list of allowed tags and attributes.
5. Never run code, delete a file or contact a server because a document asks for it. The author's scripts wait for the user's permission, see section 4.
6. If security settings are missing or damaged, open read-only or refuse. Never fall back to "no protection".

## 10. Web

- The browser reads the index at the end of the file, then only the parts it shows. The server must accept range requests on the drive.
- Saving sends the changed parts. The server writes the clean file, with one save at a time per document and a check that nobody saved in between.
- Desktop, web and server share one specification and one set of sample files.

## 11. Reading in Word and LibreOffice

Neither can open `.xddoc` alone, but an extension installed by the user can add it.

| Where                     | What is possible                                                               | To know                                                                               |
| ------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| LibreOffice               | An extension adds `.xddoc` as a file type, so it opens like any other document | We build and maintain it                                                              |
| Word on Windows           | A converter installed on the computer adds `.xddoc` to the Open window         | The documentation we found dates from Office 2007. To be tested on current Word first |
| Word on Mac, web and iPad | An add-in with an "Import a Dynadoc document" button                           | We found no way to add a file type, so no double-click                                |
| No installation           | A free web page that shows an `.xddoc` or converts it to `.docx`               | The page can work inside the browser, without sending the file                        |

**"Without any issue" is not realistic for everything.** Texts, headings, lists, tables and images convert well. The rest changes:

- Variables become plain text, and sheets become tables.
- Designs and slides become pictures.
- Scripts are not included.
- Protected passages stay hidden. An `.sddoc` needs the user's key, so it is not supported at first.
- Saving back from Word could lose what Word does not know. The extensions therefore start **read-only**.

**Order of work:**

1. One converter from `.xddoc` to `.docx`, shared by everything below
2. The web page
3. The LibreOffice extension
4. The Word add-in, then the Windows converter if users ask for it

## 12. Moving from today's format

- Extensions do not change. The app recognises the version from the content, not the name.
- Today's documents stay readable forever. Opening never converts them.
- The first save in the new format asks once and keeps the original as `name.v1-backup.xddoc`.
- Links with paths of a computer become IDs when the target is found. Others are listed, never dropped silently.
- An update that recognises the new format and shows a clear message ships **before** any app writes it.

## 13. Plan

| Phase                        | Content                                                       | Done when                                                                        |
| ---------------------------- | ------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| 1. Specification and library | Specification, schemas, samples, reader and writer, converter | A separate small reader, written only from the specification, opens every sample |
| 2. Desktop, optional         | Working copy, background Save, versions                       | No lost data in 1,000 forced stops. Save under 1 s at 200 MB                     |
| 3. Long documents            | The editor loads visible pieces only                          | First page of 5,000 under 2 s                                                    |
| 4. Protected parts, `.sddoc` | Section 7 and 8                                               | Outside security review passed                                                   |
| 5. Web                       | Range reading, saving parts                                   | Same tests as desktop                                                            |
| 6. Word and LibreOffice      | Converter to `.docx`, web page, extensions (section 11)       | The sample files open in both with no text missing, except protected text        |
| 7. By default                | After a period of optional use                                | No open data-loss bug                                                            |

The format alone does not make very long documents fast. Today the editor builds every page at once: phase 3 is what changes that.

## 14. Decisions needed

| #   | Question                                                                     | Recommendation                                                   |
| --- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| 1   | ZIP of small parts for both extensions?                                      | Yes                                                              |
| 2   | Follow Microsoft's packaging rules (OPC)?                                    | No. A simple JSON manifest is easier for others to read          |
| 3   | Accept a slower Save on large documents, so that every tool reads them well? | Yes. Edits are already safe before Save                          |
| 4   | Publish the specification of both formats, with a free reader library?       | Yes. Keep the key service private                                |
| 5   | Keep texts in HTML, and use JSON for the rest?                               | Yes. Documents stay editable as code, in Dynadoc or any editor   |
| 6   | May a document contain JavaScript?                                           | Yes, but it runs only if the user allows it, in an isolated area |
| 7   | Build extensions for LibreOffice and Word?                                   | Yes, reading only at first, after the converter to `.docx`       |

## 15. Not verified

- Measured with test data, not inside Dynadoc. Encryption was not measured.
- SQLite and the ZIP were both measured with the operating system's normal disk confirmation, on macOS only.
- Windows was not tested. An antivirus or a cloud folder can slow down or block replacing a file.
- The ISO rules were taken from summaries, not from the full standard.
- The Word and LibreOffice options come from their documentation. No extension was built or tried.
- `.sddoc` was designed from its goals. The current closed component was not studied from the inside.

Sources: [ISO/IEC 21320-1](https://www.iso.org/standard/60101.html), [Library of Congress on ISO/IEC 21320-1](https://www.loc.gov/preservation/digital/formats/fdd/fdd000361.shtml), [ZIP structure](<https://en.wikipedia.org/wiki/ZIP_(file_format)>), [HPKE, RFC 9180](https://www.rfc-editor.org/rfc/rfc9180), [Office add-ins](https://learn.microsoft.com/en-us/office/dev/add-ins/overview/office-add-ins), [Word external converters](https://msdn.microsoft.com/nb-no/library/dd300649.aspx), [LibreOffice type detection](https://api.libreoffice.org/docs/idl/ref/servicecom_1_1sun_1_1star_1_1document_1_1TypeDetection.html), [filter extensions](https://wiki.openoffice.org/wiki/Filter_extensions).
