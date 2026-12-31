# FileWall

Every document you have, already open on one wall. Zoom in to write, zoom out to think.

Point the wall at the places where you already keep your documents. It finds everything in them and lays all of
it out, each file in its own formatting, on one endless lattice where nothing overlaps. Click a page and you are
writing in the real file. If you want, the same wall is also in the cloud, open in any browser and kept in step.

## Start it

You need [Node.js](https://nodejs.org) 22.18 or newer. In this folder:

    npm install
    npm run desktop

The first start also downloads Electron, the window the app runs in.

To get a normal app you can keep in Applications or on the desktop:

    npm run app

It makes the app for the computer you run it on and says where it put it.

## Bring your storage

The first screen lists what it finds on your computer. Tick as many as you like; they all go on one wall.

| Your documents are in | How they get on the wall |
| --- | --- |
| iCloud Drive, Dropbox, OneDrive, Google Drive | Tick it. The wall reads the folder that its app keeps on your computer |
| Any folder, drive or stick | Tick it, or pick it with **Another folder** |
| Amazon S3, Cloudflare R2, Backblaze B2, or anything else that speaks S3 | **A bucket**, with an access key |
| Nextcloud, Synology, or any other WebDAV server | **A server**, with your name and an app password |

- Files stay where they are and keep being the real thing. There is no import. What changes there, in any program, changes on the wall.
- The wall keeps its layout, earlier versions and open suggestions in a hidden `.wall` folder in each storage, so every computer that opens it sees the same wall.
- When an agent has to ask first, what it wants to change waits under **Suggestions** until you accept it or turn it down. The file stays as it is until then.
- On a Mac, iCloud Drive includes what Finder shows in it: the folders of Pages, Obsidian and other apps, and Desktop and Documents if you keep those in iCloud.
- Files that are only in the cloud are listed, and fetched when you open them.
- Google Docs are only links in a Google Drive folder. To have their pages, open Google Drive in the browser, download the folder, and add what you get. Google turns everything into Word, Excel and PowerPoint files on the way.
- One storage can put up to 250,000 files on the wall. Tested with 210,000 on a laptop from 2017: the wall was up after about 15 seconds, and a search took less than one. The wall notices how fast a computer is and draws accordingly.
- A connection that breaks in the middle of a file is picked up again by itself. A large file may take as long as it needs.

In the web app you can open buckets and servers from any device. A folder on the computer needs Chrome or Edge.

## What you see

| | |
| --- | --- |
| You can write in | Word (`.docx`), Markdown, plain text, Fountain screenplays |
| Shown page by page | PDF, Pages, old Word files (`.doc`) back to Word 6, RTF, OpenDocument text, EPUB, web pages, Final Draft scripts, letters saved from a mail program (`.eml`, `.msg`) |
| Shown as sheets or slides | Excel, Numbers, CSV, PowerPoint, Keynote, old and new, and OpenDocument sheets, slides and drawings |
| Shown as texts, in the order of the binder | Scrivener projects |
| Shown as pictures | Photos, SVG. HEIC photos from an iPhone appear on a Mac or a Windows PC, which know how to read them |
| Shown as a card | Everything else. One click opens it in its usual app |

Files that can only be read here have a button for their usual app. What you save there turns up on the wall by
itself, also when the file came from a bucket or a server.

They come close to how their own programs show them: pages of the right size, headers, footnotes and page numbers,
tables, charts, shapes and pictures. Fonts that aren't on your computer are replaced by ones that take up the same
room, where there are any.

**Other ways to look.** The button next to Find lays the same files out by date or by kind, or shows only the
PDFs, only the spreadsheets and so on. Your own arrangement comes back exactly as you left it.

**Finding in a very large wall.** From far away, the color shows how many files in each spot have the word, and each area
says how many it has. Sort by date or kind while searching, and you see the same files gather in other places.

**Long documents.** Press **U**, and every page is spread out side by side: a whole novel at a glance. Zoom in on any
page and write there.

## Make it yours

Out of the box it is a plain, quick file browser. From there it goes as far as you like:

- **Looks** change colors, type, spacing and the shape of windows.
- **Setups** are looks with rules, such as "films become cases on a shelf" or "pictures become cards in a binder". Several come with the app.
- **Things and backdrops:** a file can be a case, a book, a framed print or a card. Its area can be a shelf, cork, wood or metal, and it can close to a row of spines.
- **Outlines:** any window can be an oval, a stamp, a torn page, a puzzle piece or a path you draw. It is one value that stays with the document.

A look or a setup is one small text file. Share it, change it by hand, or ask an agent to write one.

## With an agent

FileWall has a door for agents that speak MCP, such as Claude. It is off until you turn it on in the app. You choose what an
agent may do: only look, ask before each change, or change files. It can search, read, write, arrange windows and change how
the wall looks. It can't delete a file, leave the folders on the wall or see hidden files. Every change it makes is listed, and changes to files can be undone.

## Turn on the cloud

The cloud half runs on your own Cloudflare account, so nobody else holds your documents.

    npm run cloud

It signs you in, makes a private place for the files, and gives you an address and a key. In the desktop app,
click **Only on this computer** at the top right and enter both. On your phone or any other computer, open the
address and enter the key.

- R2, Cloudflare's file storage, has to be switched on once in their dashboard. It asks for a payment method. 10 GB a month are free.
- Your computer reads the files and sends their words and a rough picture of each first page along, so Find and the map work on the phone without fetching everything.
- Run `npm run cloud` again after changing the code. `npm run cloud -- --new-key` changes the key.
- Anyone with the key can read and change your wall. Keep it in a password manager.

To try the web app without an account, put `WALL_KEY=any-long-text-of-20-letters` in a file called `.dev.vars`,
run `npm run web` and open http://127.0.0.1:5178.

## Getting around

| | |
| --- | --- |
| Zoom | Scroll wheel, or pinch |
| Move | Drag, or two fingers |
| Write in a page | Click it. Esc goes back |
| Read a PDF or a spreadsheet | Click it. The wheel scrolls, the arrow keys turn pages, Esc goes back |
| The whole wall | 0 |
| Zoom to an area | Hold Z and drag |
| Find on every page | Cmd or Ctrl+F |
| Move a window or a group | Drag its title |
| Show more pages | Drag the bottom edge, or U for all of them |
| Minimize, group, rename | M, Cmd or Ctrl+G, double-click the title |

Press **?** in the app for the rest. Under Shortcuts you can also choose whether the wheel zooms or moves.

## What it does with your files

- Every save keeps the version before it. Right-click a window, then **Earlier versions**.
- If a file changes in two places at once, both versions stay on the wall, side by side.
- Removing a window moves its file to the trash.
- If a drive is unplugged or a server can't be reached, its windows stay until it is back.
- Keys and passwords are locked with your computer's keychain, or in your own cloud. They are never shown to the browser again.

## Changing the code

    shared/    the lattice, the readers for each kind of file, and one engine for every kind of storage
    src/       the wall itself, the same code on the desktop and on the web
    desktop/   the desktop app: folders, reading in the background, sync, the window
    cloud/     the Cloudflare Worker: one Durable Object per wall, files in R2
    blood/     the parts written in Blood, and the WebAssembly they become
    test/      the tests

`src/pages/` draws each file once as light, still pages and keeps them on the device: `flow-pages.ts` sets running
text on sheets of paper, `sheet-pages.ts`, `slide-pages.ts` and `odp-pages.ts` draw spreadsheets and slides, and
`shapes.ts` and `chart.ts` what lies on them. From far away the wall is a
map drawn on one canvas, and real pages take over when you come closer. The live editor opens only over the page
you click.

`npm run check` looks for mistakes in the code and `npm test` runs the quick tests. The others drive the real app
and need `npm run build:desktop` first. They also test the cloud when `npm run web` is running in another window:

    node --test test/place.test.ts test/sync.test.ts test/storage.test.ts test/app.test.ts

To include a real bucket and a real server, start [rclone](https://rclone.org) as the first lines of
`test/place.test.ts` show.

The Word editor is [docx-editor](https://www.docx-editor.dev) (Apache 2.0). PDFs are drawn by pdf.js.

## License

[Apache 2.0](LICENSE). The parts made by others are in [LICENSES.md](LICENSES.md). To change something, start with
[CONTRIBUTING.md](CONTRIBUTING.md). To report a security problem, see [SECURITY.md](SECURITY.md).
