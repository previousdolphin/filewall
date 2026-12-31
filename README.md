# FileWall

Every file you own, on one wall. Zoom in to write, zoom out to think.

FileWall opens your folders, cloud drives and servers as one wall you can zoom. Each document hangs there in its own
formatting. You can search every page at once, write in the real files, and hang things the way you think about them.
The files stay where they are, and there is no import.

It keeps the version before every save. It is still new, though, so try it on a copy of a folder first.

## Install

On a Mac with macOS 13 or newer, or on Linux:

    curl -fsSL https://filewall.placeright.now/install.sh | sh

For Windows, take the zip from the [releases](https://github.com/previousdolphin/filewall/releases/latest). From the source, with
[Node.js](https://nodejs.org) 22.18 or newer:

    git clone https://github.com/previousdolphin/filewall
    cd filewall
    npm install
    npm run desktop

[Install FileWall](docs/install.md) has the rest: what the script does, the first start, updating and removing.

## Guides

| | |
| --- | --- |
| [Your first wall](docs/start.md) | Put a folder on a wall, move around in it and open a document |
| [What it can read](docs/formats.md) | Every kind of file, and what you can do with it |
| [Find](docs/search.md) | Words, folders, dates and patterns, in all your files at once |
| [Arrange, sort and list](docs/arrange.md) | Groups, boxes, pages side by side, and the wall as a list |
| [Write, and get old versions back](docs/write.md) | Edit in place, and get back an earlier version or a deleted file |
| [Folders, clouds and servers](docs/storages.md) | Google Drive, SharePoint, buckets and servers on the same wall |
| [Share a view](docs/share.md) | Save an arrangement for others, and know what they can see |
| [Your wall on a phone](docs/server.md) | Your own wall in a browser, from a server that belongs to you |
| [Looks and rules](docs/looks.md) | Colors, shelves, frames and puzzles, and how to write your own |
| [Let an agent work on it](docs/agent.md) | Connect Claude Code or another agent, and set its limits |
| [Limits](LIMITS.md) | What it can't do, how large it gets, who can see what, and what nobody has tried yet |

## What it does with your files

- Every save in FileWall keeps the version before it. What another program saves over a file in a folder isn't kept.
- If a file changes in two places at once, both versions stay on the wall, side by side.
- Removing a document moves its file to the trash of your computer, or into the hidden folder `.wall/trash` where there is no such trash.
- If a folder is in your own cloud as well, each copy is deleted by itself, and FileWall warns before the last one goes.
- Files that could be programs are shown, and you are asked before one in a folder is opened. From a bucket or a server, the desktop app doesn't open them at all.
- There is no account and no usage statistics. Your files never pass through a server of the project.

## Changing the code

    shared/    the lattice, the readers for each kind of file, and one engine for every kind of storage
    src/       the wall itself, the same code on the desktop and on the web
    desktop/   the desktop app: folders, reading in the background, sync, the window
    cloud/     the web half: api.ts and room.ts are the same everywhere, server.ts runs them on any computer, worker.ts on Cloudflare
    blood/     the parts written in Blood, and the WebAssembly they become
    docs/      the guides
    test/      the tests

`src/pages/` draws each file once as light, still pages and keeps them on the device. From far away the wall is a map
drawn on one canvas, and real pages take over when you come closer. The live editor opens only over the page you click.

`npm run check` looks for mistakes in the code and `npm test` runs the quick tests. Two more drive the real app and need
`npm run build:desktop` first:

    node --test test/storage.test.ts test/app.test.ts

They test the web half as well if it is running in another window: `npm run web`, with a `WALL_KEY` in `.dev.vars`, or
`npm run serve`. Give the tests the same `WALL_KEY`, and as `WALL_URL` http://127.0.0.1:5178 for the first or
http://127.0.0.1:5180 for the second. To include a real bucket and a real server, start [rclone](https://rclone.org) as the
first lines of `test/place.test.ts` show.

The Word editor is [docx-editor](https://www.docx-editor.dev) (Apache 2.0). PDFs are drawn by pdf.js.

## License

[Apache 2.0](LICENSE). The parts made by others are in [LICENSES.md](LICENSES.md). To change something, start with
[CONTRIBUTING.md](CONTRIBUTING.md). To report a security problem, see [SECURITY.md](SECURITY.md).
