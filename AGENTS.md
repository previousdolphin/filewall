# For coding agents

FileWall lays out every document a person has on one zoomable wall, where they can search, arrange and write in the real files. Read `README.md` for what it does and `CONTRIBUTING.md` for what a change should keep.

| Folder | What is in it |
| --- | --- |
| `shared/` | The lattice, a reader for each kind of file, looks and rules, and one engine for every kind of storage |
| `src/` | The wall itself, the same on the desktop and on the web |
| `desktop/` | Folders, reading in the background, sync, agents, the window |
| `cloud/` | The web half. `api.ts` and `room.ts` know nothing about where they run; `server.ts` puts them on any computer with Node, `worker.ts` on Cloudflare. A change belongs in the first two, and the tests in `test/sync.test.ts` run against either |
| `blood/` | The parts written in Blood, and what they compile to |
| `docs/` | The guides. When a change alters what a person sees or does, change the guide too |
| `test/` | The tests |

- `Place` (`shared/place.ts`) is one storage over a `Disk`: a folder, a bucket or a server. `Hub` puts several on one wall.
- Each person's layout lives in a hidden `.wall` folder at the top of a storage, without the names of files (`shared/pieces.ts`). Versions and suggestions about a document live in a `.wall` folder beside it, so whoever can read the folder can read them, and nobody else (`shared/proposals.ts`). No file in there has two writers, and nothing that arrives in there ever changes a document.
- What people can type into Find is written once, in `shared/find.ts`, for the desktop, the cloud, the browser and agents. Regular expressions run in `shared/regex.ts`, never in the language's own engine: people type them, agents send them, and they may not freeze anything. `test/find.test.ts` checks that the index, the texts and the drawn pages agree.
- A shared view is a file, `Name.wall`, that people edit and pass on (`shared/views.ts`, `src/stores/shared.ts`). Treat it as untrusted. It finds documents by their id, and those whose id isn't known here by a hash of their path as seen from its own folder. Never by name.
- The storage decides who may open what. Never write something about a document to a place where more people can read it than can read the document. `LIMITS.md` says what is promised; when a change alters that, change the page too.
- `shared/skim.ts` reads a file's words, length and rough first page in a few milliseconds. From far away the wall is one drawn map (`src/ui/map.ts`), and a live editor opens only over the page that was clicked.
- `shared/tools.ts` defines what agents can do on a wall. `desktop/agents.ts` does it, and `blood/gate` stands in between.
- On Cloudflare, the cloud half uses the `cf` command and `cloudflare.config.ts`. Don't add a Wrangler configuration.
- Run `npm run check` and `npm test` before you say something is done. Test on a copy of a folder.
- Never commit `.dev.vars`, `.wall-key`, `.lock-key` or `.cloudflare/`.
