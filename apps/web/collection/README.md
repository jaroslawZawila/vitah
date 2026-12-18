# Colección: the homes' 3D tours

The login page links to `/coleccion` ("Ver la colección de viviendas"), a list of homes. Each home's card opens its
3D tour at `/coleccion/<slug>`, which anyone can open without signing in.

A tour comes from the 3D generator as **one self-contained HTML file**: three.js, the geometry and every texture
inlined as base64 (about 17 MB). That file is never served or committed: it would download in one block and freeze
the page while decoding, and it would weigh the public repository down with every new export. Instead:

| Step | What | Where |
|---|---|---|
| Export | The generator's HTML file, **anonymised** (no owner, address, town or plot) | `collection/source/<slug>.html` (git-ignored) |
| Build | `node collection/build.mjs collection/source/<slug>.html <slug>` | files → `public/coleccion-assets/<slug>/` (git-ignored); manifest → `app/coleccion/homes/<slug>.ts` (committed) |
| Upload | `COLLECTION_BLOB_READ_WRITE_TOKEN=… node collection/upload.mjs <slug>` | the collection's **public** Blob store, `coleccion/<slug>/…` |
| Configure | `COLLECTION_ASSETS_URL` on Vercel (Production), as the upload prints it | read on each request: no new build |

Run them from `apps/web`, in that order: **upload before committing a new manifest**. The deployed manifest names
files by their content, so if it reaches production before its files do, the tour can't load. Older files stay in the
store, unused: their names are never reused.

In development `next dev` serves the build's files from `public/`. Without `COLLECTION_ASSETS_URL`, and in development
until the build has run, the collection is hidden: no link on the login page, `/coleccion` answers 404. An address
under `/coleccion/` that is no tour (an old link) goes to the list.

What the build does (`build.mjs`):

- **The viewer** (`viewer.<hash>.js`): the export's script, patched to read its data through the page's loader
  (`VIEWER_PATCHES`). Each patch must match exactly once, so an export from a newer generator that changed the code
  fails the build, never a visitor's browser. Fix the patch list then.
- **The data**: the geometry and the model settings (gzip, as the viewer inflates them), the walls and the texture
  index, and the textures in packs: one shared, and one per finish style (only that style's lighting). The first
  visit downloads the shared pack and the default style's (`?estilo=` picks another); another style's is fetched
  when the visitor chooses it.
- **The page**: the export's markup and CSS go into the manifest. `app/coleccion/[slug]/route.ts` serves them as a
  document of its own: not a React page, because the viewer's CSS would leak into the portal's. The styles and
  scripts carry the request's nonce (the page policy in `proxy.ts`). `boot.ts` is the loader. It starts every
  download at once and shows their progress on the export's bar, then the viewer's own steps.

Every file is named by its content and cached for a year. A new export makes new names, so there is nothing to
invalidate. The viewer's controls and rooms are only in Spanish (they come from the export), so the tour page is
Spanish whatever the language; the collection page is translated (`collection` in `messages/`).

A new home: put its export in `collection/source/`, build it, add it to `HOMES` (`app/coleccion/homes.ts`) and its
text to `collection.homes.<key>` in `es.json` and `en.json`, then upload.

The public store: create it once on Vercel (Storage → Blob, access **public**), separate from the private store of
the clients' documents, and keep its token out of the project's environment variables (only the upload needs it).
