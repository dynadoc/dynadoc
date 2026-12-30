# The Dynadoc file format

A Dynadoc document is an `.xddoc` file, or an `.sddoc` file when it is sealed. There are no other document types. This page is for people who change the format in Dynadoc, or who read and write these files with another program.

The code is in [src/main/documentFormat](../src/main/documentFormat). The server has the same rules in Go. A change to one needs the same change in the other, and here.

## In short

- An `.xddoc` is an ordinary ZIP file. Any ZIP tool can list it, read it and repair it.
- Texts are HTML, settings are JSON, images are image files. They can be edited as code.
- `tree.json` gives the name, the folder and the kind of each file of the document. Parts are named by ID.
- Links between files use IDs, not paths.
- Protected passages and the rules of the document are in their own parts.
- An `.sddoc` holds the same parts, each one encrypted.

## Layout of an `.xddoc`

```
mimetype                     application/vnd.dynadoc.document+zip
manifest.json                what the file is
tree.json                    the files and folders of the document
content/<id>/item.json       what a text, a sheet or a canvas is made of
content/<id>/<hash>.html     a text, or a piece of a long one
content/<id>/<hash>.yjs      the state of a sheet, a slide or a design
changes/<id>.json            changes of a slide or a design since that state
data/<id>.json               variables and other JSON files
media/<hash>.png             images, videos, sounds
code/<id>.css                styles and scripts
files/<id>.pdf               any other file
protected/<id>.bin           an encrypted passage of a text
security/policy.json         who may do what in each text
history/                     the versions the user chose to keep
preview/                     optional, for other programs
ext/<name of the program>/   parts of other programs
```

`mimetype` is the first part and is not compressed, so the type can be read from the first bytes of the file. The order of the other parts means nothing.

The ZIP uses only common features: parts stored or compressed with deflate, names in UTF-8, ZIP64 when a size needs it. There is no encryption at the ZIP level.

## manifest.json

```json
{
  "format": "dynadoc",
  "version": "1.0",
  "id": "11111111-1111-4111-8111-111111111111",
  "requires": ["tree/1", "text/1"],
  "uses": ["history/1"],
  "main": "n_550d3eb3f20b5eff",
  "savedBy": "Dynadoc 1.7.0"
}
```

| Field      | Meaning                                                                      |
| ---------- | ---------------------------------------------------------------------------- |
| `format`   | Always `dynadoc`. Without it the file is not a Dynadoc document.             |
| `version`  | Major and minor number. See [Changing the format](#changing-the-format).     |
| `id`       | The ID of the document, the `uuid` of its `index.info.json` when it has one. |
| `requires` | What a program must understand to open this file.                            |
| `uses`     | What it holds that a program may ignore. Optional.                           |
| `main`     | The ID of the main text. Optional.                                           |
| `savedBy`  | The program that wrote the file. For information only.                       |

The words of `requires` are `tree/1`, `text/1`, `sheet/1`, `canvas/1`, `changes/1`, `protected/1` and `policy/1`. A file lists only those it needs.

The ID of the document is only here. It is not in the name of the file, nor in a folder of the ZIP: `Report.xddoc` is just called `Report.xddoc`.

## tree.json

```json
{
  "items": [
    { "id": "n_1", "name": "projects", "kind": "folder" },
    { "id": "n_2", "name": "May.html", "kind": "text", "parent": "n_1" },
    {
      "id": "n_3",
      "name": "photo.png",
      "kind": "media",
      "part": "media/6b7fa434f92a8b80aab02d9bf1a12e49.png",
      "size": 70,
      "hash": "6b7fa434…"
    }
  ]
}
```

| Field          | Meaning                                                                                                                    |
| -------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `id`           | 1 to 64 letters, digits, `_` or `-`. It stays the same when the item is edited or renamed, as far as it is known.          |
| `name`         | The name of the file or folder. Not a path.                                                                                |
| `kind`         | `folder`; `text`, `sheet` or `canvas`, described by an `item.json`; `data`, `media`, `code` or `file`, which are one part. |
| `parent`       | The ID of the folder that holds it. Absent at the top.                                                                     |
| `part`         | The content, for an item that is one part.                                                                                 |
| `size`, `hash` | Size in bytes and SHA-256 of that part.                                                                                    |

A reader must refuse a name that is empty, `.`, `..` or `.dynadoc` in any case, or that holds `/`, `\` or a control character. It must also refuse two items with the same ID or path, a parent that is not a folder, and a folder inside itself.

**Editing a part by hand is allowed.** `size` and `hash` then no longer match. A reader accepts that when the checksum of the ZIP is right: it tells an edit from damage.

**Media parts are named by their content**, so an image used twice is stored once.

## item.json

```json
{
  "type": "text",
  "pieces": [
    { "part": "content/n_2/f7f3bd6054b70a674d4c90fd.html", "size": 199, "hash": "f7f3bd60…" }
  ],
  "protected": ["p_ea66cc6d7b239ce08a5d0443d1c1aead"],
  "info": { "title": "May" },
  "settings": { "zoom": 1.5 },
  "policy": true
}
```

| Field              | Meaning                                                               |
| ------------------ | --------------------------------------------------------------------- |
| `type`             | The same as `kind` in the tree.                                       |
| `pieces`           | Read one after the other, they are the content.                       |
| `protected`        | The encrypted passages of a text.                                     |
| `changes`          | The part with the changes to apply after the pieces of a canvas.      |
| `data`             | Other fields of a canvas.                                             |
| `info`, `settings` | What the working folder has as `May.info.json` and `May.config.json`. |
| `policy`           | `true` when the text has rules in `security/policy.json`.             |

**Text.** HTML. Above 1 MB (about 280 pages) Dynadoc cuts it before some of its blocks (`<p>`, `<h1>`, `<table>`…). Each piece is named by its content, so changing a paragraph changes one or two pieces. A program that writes a text as one piece is right too.

**Sheet.** The state of a spreadsheet, as [Yjs](https://github.com/yjs/yjs) bytes.

**Canvas.** A slide or a design. The piece is a Yjs state. `changes/<id>.json` is a list of later Yjs updates in base64, oldest first.

## Protected passages

An encrypted passage is not in the HTML. The text has `data-protected="p_…"` in its place, and `protected/p_….bin` has the encrypted value. The ID is `p_` and the first 32 characters of the SHA-256 of that value. The key is never in the file.

A program that does not have the key can still show the rest, and must keep these parts when it saves.

## Rules

`security/policy.json` has the rules of each text, by item ID:

```json
{
  "items": {
    "n_2": { "security": {}, "reviewSettings": {}, "restrictionRules": [], "exports": [] }
  }
}
```

When `item.json` says `"policy": true` and the rules are missing, the document is damaged. A reader must never take that for "no rules". A record in `exports` has the name of the exported file, not its path.

In an `.xddoc` the rules tell a program what to do; they are not a lock. Sealing is what prevents reading.

## Links to the document's own files

The editor writes links with the full path of the folder it works in. In the file they have the ID of the item instead, in texts, in `data` parts, and in `info` and `settings`. Opening the document writes the paths of the new folder. So links work on another computer, and the file does not tell the name of the user.

| In the file  | Meaning                                                 |
| ------------ | ------------------------------------------------------- |
| `item:n_12`  | the path of the item                                    |
| `item:~n_12` | the path, written with `encodeURI`                      |
| `item:%n_12` | the path, written with `encodeURIComponent`             |
| `item:=n_12` | the characters `item:n_12`, when a text really has them |

A path that is not an item keeps its end, and only the folder is replaced:

| In the file     | Meaning                                                  |
| --------------- | -------------------------------------------------------- |
| `ddoc-root:/`   | the path of the folder and `/`                           |
| `ddoc-root:.`   | the path of the folder                                   |
| `ddoc-root:~/`  | the path written with `encodeURI`, and `/`               |
| `ddoc-root:%2F` | the path and `/`, written with `encodeURIComponent`      |
| `ddoc-root:=`   | the characters `ddoc-root:`, when a text really has them |

After the mark the separator is always `/`. In HTML the path has `&` written `&amp;`. In JSON it is escaped like any JSON string. A text that is not UTF-8 or is above 256 MB is kept byte for byte.

## Kept versions

`history/index.json` lists the versions the user chose to keep: `{"versions": [{"path", "kind", "pieces", "protected"}]}`. `kind` is `text` or `file`. They go with the document when it is sent. The automatic versions of the application stay on the computer.

## What stays out of the file

`.git`, `.svn`, `.hg`, `.DS_Store`, `Thumbs.db`, `desktop.ini`, `share.meta.json` (how the document was shared), and the private files of the application (`.history`, `.dynadoc-shadow`, `.<uuid>`, `.<name>.<uuid>`, `.dynadoc`). Other hidden files are kept.

## Opening

1. Read the list of the ZIP. Without a `manifest.json` whose `format` is `dynadoc`: `DOCUMENT_UNKNOWN`.
2. Refuse a major version above 1, or an unknown word in `requires`: `DOCUMENT_TOO_NEW`.
3. Read and check `tree.json`: `DOCUMENT_DAMAGED` when it is wrong.
4. Check the limits: 200,000 items, 20 GB once unpacked, and above 100 MB no more than 200 times the size of the file. A part used by several items counts each time.
5. Unpack next to the final folder and check each part. A missing or damaged part stops here and is named in the message. Nothing was changed yet.
6. Put the result in place.

## Saving

Dynadoc writes a new file next to the old one, waits until it is on the disk, then renames it over the old one. A failed save leaves the old file as it was. A file that is too new is never overwritten.

Parts that did not change are copied from the old file as they are, still compressed. That is why saving is fast. A part is copied without looking at the file only when all of this is true: the size and date are the ones noted at the last save, the old file is the one this folder was last read from or saved to, and no item was added, removed or renamed.

### The working folder

Dynadoc works on an unpacked copy of the document, in its private storage. On the web that copy is a folder on the user's drive. It has the ordinary names of the files, and a hidden folder called `.dynadoc`. That is the name of a private folder, not a type of document. It holds:

- `state.json`: the ID of each item, and the fields Dynadoc does not know;
- `local.json`: paths, sizes and dates on this computer. It never leaves it;
- `extra/`: the parts Dynadoc does not know.

Without this folder a document still opens and saves. Its items then get new IDs.

The private storage keeps each working copy in `<ID of the document>/<its name>/`, whether the document was made in Dynadoc or opened from a disk. Two documents with the same name stay apart, and sharing, access rules, live editing and versions follow the ID when a document is renamed. A second file with the same ID (a copy made in the file manager) gets a folder and an ID of its own.

On a computer:

- only the user's account can enter the storage;
- a file is written beside the old one, then takes its place. A crash or a full disk leaves the old content or the new one, never a part;
- a document is unpacked beside its folder, then moved into place. A damaged file changes nothing;
- a copy not used for 30 days is removed when it is the same as its file. A document that was never saved, or has changes its file does not have, is always kept;
- a working copy that was deleted is made again from the file.

## Other programs

- **Add parts** in `ext/<name of the program>/`, for example `ext/com.example.notes/data.json`. Dynadoc keeps them when it saves, as well as any other folder it does not know. Files at the top of the ZIP that this page does not name are not kept, and neither is `preview/`.
- **Add fields** to `manifest.json`, `tree.json`, an item or an `item.json`. Dynadoc keeps them too.
- **Read a document**: read `tree.json`, then the part of each item, or the `pieces` of its `item.json`.

## Changing the format

| Change                                                                | What to do                                                     |
| --------------------------------------------------------------------- | -------------------------------------------------------------- |
| New field or part that a reader can ignore                            | Raise the minor version.                                       |
| Something a reader must understand, or it would show a wrong document | Add a word to `requires`, only in the files that use it.       |
| The rules on this page no longer hold                                 | Raise the major version. Release the reader before the writer. |

Never give an existing field another meaning. `tests/smoke/document-format.test.mjs` checks these rules, and the sample in `tests/fixtures/document-format` was written by the server.

## Sealed documents (`.sddoc`)

An `.sddoc` is a ZIP as well. It holds the parts of an `.xddoc`, encrypted, with their names, the manifest and the tree.

```
mimetype             application/vnd.dynadoc.sealed+zip
manifest.json        format "dynadoc-sealed", version, a random ID, the methods used
keys.json            the content key, wrapped for the reading key
catalog.bin          encrypted: metadata, manifest, tree, and the key and hash of each part
sealed/….bin         encrypted parts, with random names
signature.bin        signature of the three files above
preview/index.html   a notice for other programs
```

- The content key is random, 32 bytes, and wrapped in an X25519 sealed box.
- `catalog.bin` and each part are encrypted with AES-256-GCM. Each part has its own random key, which is in the catalog. The encrypted bytes are bound to the ID of the file and the name of the part, so parts cannot be exchanged.
- Parts are compressed, then padded: their size says little about the content.
- The signature is Ed25519, over the SHA-256 of `manifest.json`, `keys.json` and `catalog.bin`. The catalog has the hash of each part, so the signature covers them.
- A reader checks the signature first, then whether this person must confirm their identity, and only then decrypts the parts.

## Limits

- Two people who edit copies of the same file still have two files: nothing merges them.
- Saving writes the whole file again, even if most of it is copied. For very large files the time depends on the disk.
- Paths inside a sheet, a slide or a design are not turned into IDs.
