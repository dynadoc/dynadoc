# The Dynadoc file format, version 2

This describes `.xddoc` files in format 2, and the sealed `.sddoc` files built on the same rules. It is for people who change the format in Dynadoc, or who read and write these files with another program.

The code is in [src/main/documentFormat](../src/main/documentFormat). The server has the same rules in Go. A change to one needs the same change in the other, and here.

## In short

- A document is an ordinary ZIP file. Any ZIP tool can list it, read it and repair it.
- Texts are HTML, sheets and settings are JSON, images are image files.
- `tree.json` says which part is which file of the document. Names and folders are only there.
- Files of the first format still open. They are ZIP files without a `tree.json` that belongs to this format.
- New files use format 2 only when **File > Save To > Use the new file format** is on. It is off by default, because versions of Dynadoc before this one cannot show such a file.

## Layout

```
mimetype                      application/vnd.dynadoc.document+zip
manifest.json                 what the file is
tree.json                     the files and folders of the document
index.html                    a notice for older versions of Dynadoc
content/<id>.html             a text
content/<id>/<hash>.html      a piece of a long text
data/<id>.json                sheets, slides, designs, variables, settings
media/<hash>.png              images, videos, sounds
code/<id>.css                 styles and scripts
files/<id>.pdf                any other file
ext/<name of the program>/…   parts of other programs
```

`mimetype` is the first part and is not compressed, so the type can be read from the first bytes of the file. The order of the other parts means nothing.

The ZIP uses only common features: parts stored or compressed with deflate, names in UTF-8, ZIP64 when a size needs it. There is no encryption at the ZIP level.

## manifest.json

```json
{
  "format": "dynadoc",
  "version": "2.0",
  "id": "11111111-1111-4111-8111-111111111111",
  "requires": ["tree/1"],
  "main": "n_550d3eb3f20b5eff",
  "savedBy": "Dynadoc 1.7.0"
}
```

| Field      | Meaning                                                                      |
| ---------- | ---------------------------------------------------------------------------- |
| `format`   | Always `dynadoc`. Without it the file is a document of the first format.     |
| `version`  | Major and minor number. See [Changing the format](#changing-the-format).     |
| `id`       | The ID of the document, the `uuid` of its `index.info.json` when it has one. |
| `requires` | What a program must understand to open the file.                             |
| `main`     | The ID of the main text. Optional.                                           |
| `savedBy`  | The program that wrote the file. For information only.                       |

## tree.json

```json
{
  "items": [
    { "id": "n_1", "name": "projects", "kind": "folder" },
    {
      "id": "n_2",
      "name": "May.html",
      "kind": "text",
      "parent": "n_1",
      "parts": ["content/n_2.html"],
      "size": 1200,
      "hash": "9f86d081…"
    }
  ]
}
```

| Field    | Meaning                                                                                 |
| -------- | --------------------------------------------------------------------------------------- |
| `id`     | Stays the same when the item is edited, renamed or moved, as far as it is known.        |
| `name`   | The name of the file or folder. Not a path.                                             |
| `kind`   | `folder`, `text`, `data`, `media`, `code` or `file`. Unknown kinds are files.           |
| `parent` | The ID of the folder that holds it. Absent at the top.                                  |
| `parts`  | Read one after the other, they are the content. Empty folders have an item and no part. |
| `size`   | Size of the content in bytes.                                                           |
| `hash`   | SHA-256 of the content, in hexadecimal.                                                 |

A reader must refuse a name that is empty, `.`, `..` or `.dynadoc` in any case, or that holds `/`, `\` or a control character. It must also refuse two items with the same ID or path, a parent that is not a folder, and a folder inside itself.

**Editing a part by hand is allowed.** `size` and `hash` then no longer match. A reader accepts that when the checksum of the ZIP is right: it tells an edit from damage.

**Media parts are named by their content**, so an image used twice is stored once.

**Long texts are cut into pieces.** Above 1 MB (about 280 pages) Dynadoc cuts a text before some of its blocks (`<p>`, `<h1>`, `<table>`…), and names each piece by its content. Changing a paragraph changes one or two pieces. A program that writes a text as one part is right too.

## Links to the document's own files

The editor writes links with the full path of the folder it works in. In the file, inside `text` and `data` parts, that path is replaced by a mark. Opening the document puts the path of the new folder in its place. So links work on another computer, and the file does not tell the name of the user.

| In the file     | Meaning                                                  |
| --------------- | -------------------------------------------------------- |
| `ddoc-root:/`   | the path of the folder and `/`                           |
| `ddoc-root:.`   | the path of the folder                                   |
| `ddoc-root:~/`  | the path written with `encodeURI`, and `/`               |
| `ddoc-root:%2F` | the path and `/`, written with `encodeURIComponent`      |
| `ddoc-root:=`   | the characters `ddoc-root:`, when a text really has them |

After the mark the separator is always `/`. In HTML the path has `&` written `&amp;`. In JSON it is escaped like any JSON string. A text that is not UTF-8 or is above 256 MB, and a `data` part that does not start with `{`, `[` or `"`, are kept byte for byte: some sheets keep binary data there.

## What stays out of the file

`.git`, `.svn`, `.hg`, `.DS_Store`, `Thumbs.db`, `desktop.ini`, `share.meta.json` (how the document was shared), the histories and markers of the application (`.history`, `.ddoc-history`, `.dynadoc-shadow`, `.<uuid>`, `.<name>.<uuid>`) and `.dynadoc`. Other hidden files are kept.

## Opening

1. Read the list of the ZIP. Without `manifest.json`, or with one whose `format` is not `dynadoc`, use the rules of the first format.
2. Refuse a major version above 2, or an unknown word in `requires`: `DOCUMENT_TOO_NEW`.
3. Read and check `tree.json`: `DOCUMENT_DAMAGED` when it is wrong.
4. Check the limits: 200,000 items, 20 GB once unpacked, and above 100 MB no more than 200 times the size of the file.
5. Unpack next to the final folder and check each part. A missing or damaged part stops here and is named in the message. Nothing was changed yet.
6. Put the result in place.

## Saving

Dynadoc writes a new file next to the old one, waits until it is on the disk, then renames it over the old one. A failed save leaves the old file as it was.

Parts that did not change are copied from the old file as they are, still compressed. That is why saving is fast. A part is copied without looking at the file only when the size and date are the ones noted at the last save, and when the old file is the one this folder was last read from or saved to.

A file that is too new is never overwritten. The first save of a first format file in format 2 keeps the original next to it, as `<name>.v1-backup.xddoc`.

### The working folder

Dynadoc works on an unpacked copy of the document. In it, the hidden folder `.dynadoc` holds:

- `state.json`: the ID and hash of each item, and the fields Dynadoc does not know;
- `local.json`: paths, sizes and dates on this computer. It never leaves it;
- `extra/`: the parts Dynadoc does not know.

Without this folder a document still opens and saves. Its items then get new IDs.

## Other programs

- **Add parts** in `ext/<name of the program>/`, for example `ext/com.example.notes/data.json`. Dynadoc keeps them when it saves, as well as any other folder it does not know. Files at the top of the ZIP that this page does not name are not kept.
- **Add fields** to `manifest.json`, `tree.json` or an item. Dynadoc keeps them too.
- **Read a document**: read `tree.json`, then join the `parts` of the items you need.

## Changing the format

| Change                                                                | What to do                                                     |
| --------------------------------------------------------------------- | -------------------------------------------------------------- |
| New field or part that a reader can ignore                            | Raise the minor version.                                       |
| Something a reader must understand, or it would show a wrong document | Add a word to `requires`, only in the files that use it.       |
| The rules on this page no longer hold                                 | Raise the major version. Release the reader before the writer. |

Never give an existing field another meaning. `tests/smoke/document-format.test.mjs` checks these rules, and the sample in `tests/fixtures/document-format` was written by the server.

## Sealed documents (`.sddoc`)

A sealed file of format 2 is a ZIP as well. What it holds is encrypted, with the names, the metadata and the tree.

> Dynadoc opens this format, but does not write it yet. Sealing keeps using the first format until the new one has had a security review.

```
mimetype         application/vnd.dynadoc.sealed+zip
manifest.json    format "dynadoc-sealed", version, a random ID, the methods used
keys.json        the content key, wrapped for the reading key
catalog.bin      encrypted: metadata, tree, key and hash of each part
sealed/….bin     encrypted parts, with random names
signature.bin    signature of the three files above
index.html       a notice
```

- The content key is random, 32 bytes, and wrapped in an X25519 sealed box.
- `catalog.bin` and each part are encrypted with AES-256-GCM. Each part has its own random key, which is in the catalog. The encrypted bytes are bound to the ID of the file and the name of the part, so parts cannot be exchanged.
- Parts are compressed, then padded: their size says little about the content.
- The signature is Ed25519, over the SHA-256 of `manifest.json`, `keys.json` and `catalog.bin`. The catalog has the hash of each part, so the signature covers them.
- A reader checks the signature first, then whether this person must confirm their identity, and only then decrypts the parts.

## Limits

- Two people who edit copies of the same file still have two files: nothing merges them.
- Saving writes the whole file again, even if most of it is copied. For very large files the time depends on the disk.
- The IDs of the items are not used by links yet. Renaming a file inside a document breaks the links to it, as in the first format.
- On the web, an open document is a folder on the drive. The file format is used there for versions, imports and sealing.
