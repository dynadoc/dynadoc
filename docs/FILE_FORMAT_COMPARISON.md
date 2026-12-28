# Should Dynadoc change its file format?

For Dynadoc contributors. Date: 2026-12-28, updated 2026-12-29. Status: **open for discussion, nothing is implemented**.

We need to decide whether to keep today's `.xddoc` and `.sddoc` format or switch to a new one. This page compares both, with their advantages and drawbacks, and ends with the questions we need your opinion on.

## In short

|                   | Today's format                                    | Proposed format                                                                                           |
| ----------------- | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| The user's file   | A ZIP of the document's folder: HTML, JSON, media | Still a ZIP: texts in small HTML files, data in JSON, permanent IDs, a version and a public specification |
| While editing     | Files unpacked in a private folder                | A private SQLite database on the computer                                                                 |
| **Main strength** | It works today, and it is simple                  | Large documents, safe evolution, readable by other apps                                                   |
| **Main weakness** | Slow on large documents, hard to change safely    | A lot of work, and a transition to manage                                                                 |

**Recommendation: switch, to the new format.**

**SQLite is never inside the file that users share.** It is only a fast, private work area, like the unpacked folder today. Users and other apps only ever see a ZIP.

## How each one works

**Today**

```text
report.xddoc ──open──▶ unpacked folder ──edit──▶ whole HTML file written again
     ▲                                                      │
     └────────────── Save: whole folder zipped again ◀──────┘
```

**Proposed**

```text
report.xddoc ──open──▶ index read, parts loaded when needed
     ▲                              │
     │                            edit ──▶ SQLite: only the changed part
     │                                              │
     └── Save: new clean ZIP, unchanged parts copied as they are ◀──┘
```

## Side by side

| Topic                     | Today                                                       | Proposed                                                                            | Better              |
| ------------------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------- |
| Work needed               | None                                                        | Large: format, editor, server and web                                               | **Today**           |
| Simplicity                | A folder in a ZIP, easy to explain                          | More rules, and two places to store data                                            | **Today**           |
| Look inside by hand       | Unzip and open the HTML in a browser                        | The same, but a long text is split into several HTML files                          | **Today**, slightly |
| Edit as code              | Yes, one HTML file per text                                 | Yes. The code view shows one page, saved as small files. Scripts ask before running | About equal         |
| Word and LibreOffice      | Cannot open it                                              | Cannot open it alone. Extensions are planned, reading only at first                 | **Proposed**        |
| Reading by other apps     | Possible, but there is no specification to follow           | Specification, sample files and a small free library                                | **Proposed**        |
| Save a large document     | 9.7 s for 201 MB                                            | 0.4 s for 222 MB                                                                    | **Proposed**        |
| Save an edit while typing | The whole text file is written                              | About 1 ms for the changed part, even in a 222 MB document                          | **Proposed**        |
| Open a large document     | Everything is unpacked first (3.3 s for 201 MB)             | The index and one part are read in 6 ms                                             | **Proposed**        |
| Move or rename a file     | Can break links, which may use full paths of the computer   | Links use permanent IDs                                                             | **Proposed**        |
| Collaboration             | The session depends on the file's path inside the document  | The session depends on a permanent ID                                               | **Proposed**        |
| Versions                  | A complete copy each time                                   | A list of parts, with unchanged parts stored once                                   | **Proposed**        |
| Future changes            | No format version: an old app cannot tell a file is too new | A version and a list of required features                                           | **Proposed**        |
| Damaged file              | Often the whole document is lost                            | Each part is checked. The damaged one is named and the others open                  | **Proposed**        |
| Protect one passage       | Mostly enforced by the app                                  | The passage is encrypted on its own                                                 | **Proposed**        |
| Sealed `.sddoc`           | Closed component, no public specification                   | Public structure, encrypted content, private key service still possible             | **Proposed**        |
| Web                       | Whole files are transferred                                 | Only the visible parts are transferred                                              | **Proposed**        |

**About the numbers.** Today's times were measured with the app's own packing code. The proposed ones come from a small test program outside Dynadoc, on a busy Mac. They show the order of magnitude, not final results. Encryption and Windows were not measured.

## Today's format

**Advantages**

- It works, and some very few people already have documents in it.
- Anyone can unzip it and read the HTML directly.
- New contributors understand it quickly.
- No migration, no new code to maintain, no new bugs from a change.
- Several safety problems were fixed recently without changing the format.

**Drawbacks**

- Every save packs the whole document again, so large documents get slower and slower.
- There is no version number. Any change we make can surprise an older app.
- Links by path are fragile, and can reveal the author's user name.
- The HTML follows no written rules, and its blocks have no permanent ID. Checking or merging it is difficult.
- Each translation is a full copy that can drift from the original.
- Other apps have no specification to follow.

## Proposed format

**Advantages**

- Editing stays fast whatever the size of the document.
- The user's file is always a complete, ordinary ZIP that any tool can read.
- We can add features without breaking old documents: fields are added, never renamed or removed, and an app keeps what it does not understand.
- Texts stay in HTML, so developers can still edit a document as code.
- Another app can support Dynadoc documents from the specification alone. This also makes Word and LibreOffice extensions possible.
- Protected passages, versions, translations and comments each have a proper place.
- The database can change without affecting users' files, because it is never shared.

**Drawbacks**

- It is a large project that touches the editor, desktop, web and server.
- Unsaved work sits in a database on the computer. It needs good recovery, and encryption for sealed documents.
- Save still writes the whole file, so it takes longer as documents grow, and needs disk space for a second copy.
- HTML is harder to check and merge than JSON. It needs clear rules on allowed tags, and an editor that keeps custom ones.
- The encryption design needs an outside security review.
- A public specification is a promise: we can no longer change things freely.

**What it does not solve.** A very long text is slow today mostly because the editor builds every page at once. The new format makes it possible to load only the visible part, but the editor must also be changed to do it.

## Three ways forward

| Choice                             | What it means                                                      | Good if                                             | Risk                                                                 |
| ---------------------------------- | ------------------------------------------------------------------ | --------------------------------------------------- | -------------------------------------------------------------------- |
| **A. Keep today's format**         | Fix bugs only                                                      | Documents stay small and few other apps matter      | Limits stay, and changing later is harder with more documents in use |
| **B. Improve it little by little** | Add a version number, IDs and faster packing to the current layout | We cannot take on a large project now               | Several transitions instead of one. Whole-file texts remain          |
| **C. Switch to the new format**    | The proposed format                                                | We want large documents, collaboration and openness | More work                                                            |

We recommend **C**. If there are not enough people for it, **B** is a reasonable first step, starting with the version number: it is useful in every case.

## If we switch

| Step                                | We continue only if                                                       |
| ----------------------------------- | ------------------------------------------------------------------------- |
| 1. Specification, samples, library  | A small reader written only from the specification opens every sample     |
| 2. Update that recognises new files | It is released **before** any app writes the new format                   |
| 3. Desktop, as an option            | No saved data is lost in 1,000 forced stops                               |
| 4. Long documents in the editor     | The first page of a 5,000-page document appears in under 2 s              |
| 5. Protection and `.sddoc`          | The outside security review is passed                                     |
| 6. Web                              | The same tests pass on web and desktop                                    |
| 7. Word and LibreOffice             | The sample files open in both with no text missing, except protected text |
| 8. New format by default            | No known bug that loses data                                              |

## Your opinion

Please answer with a choice and a short reason:

1. Do you prefer **A, B or C**?
2. Which drawback of the proposed format worries you most? Is one missing?
3. Do you have, or know, large documents we could use as tests?

The [detailed proposal](FILE_FORMAT_PROPOSAL.md) has the file layout, editing as code, the Word and LibreOffice extensions, the encryption design and the measurements. A [first proposal based on SQLite](FILE_FORMAT_PROPOSAL_1_SQLITE_NOT_APPROVED.md) was not approved, and says why.
