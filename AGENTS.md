# For coding agents

FileWall lays out every document a person has on one zoomable wall, where they can search, arrange and write in the real files. Read `README.md` for what it does and `CONTRIBUTING.md` for what a change should keep.

| Folder | What is in it |
| --- | --- |
| `shared/` | The lattice, a reader for each kind of file, looks and rules, and one engine for every kind of storage |
| `src/` | The wall itself, the same on the desktop and on the web |
| `desktop/` | Folders, reading in the background, sync, agents, the window |
| `cloud/` | A Cloudflare Worker, one Durable Object per wall, files in R2 |
| `blood/` | The parts written in Blood, and what they compile to |
| `test/` | The tests |

- `Place` (`shared/place.ts`) is one storage over a `Disk`: a folder, a bucket or a server. `Hub` puts several on one wall.
- Layout, versions and suggestions live in a hidden `.wall` folder inside each storage. No file in it has two writers, and nothing that arrives in it ever changes a document (`shared/pieces.ts`, `shared/proposals.ts`).
- `shared/skim.ts` reads a file's words, length and rough first page in a few milliseconds. From far away the wall is one drawn map (`src/ui/map.ts`), and a live editor opens only over the page that was clicked.
- `shared/tools.ts` defines what agents can do on a wall. `desktop/agents.ts` does it, and `blood/gate` stands in between.
- The cloud half uses the `cf` command and `cloudflare.config.ts`. Don't add a Wrangler configuration.
- Run `npm run check` and `npm test` before you say something is done. Test on a copy of a folder.
- Never commit `.dev.vars`, `.wall-key` or `.cloudflare/`.
