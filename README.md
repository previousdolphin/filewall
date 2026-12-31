# FileWall

Every document you have, already open on one wall. Zoom in to write, zoom out to think.

Point the wall at the places where you already keep your documents. It finds everything in them and lays all of
it out, each file in its own formatting, on one endless lattice where nothing overlaps. Click a page and you are
writing in the real file. If you want, the same wall is also in the cloud, open in any browser and kept in step.

## Start it

You need [Node.js](https://nodejs.org) 22.18 or newer. In this folder:

    npm install
    npm run desktop

The first start also downloads Electron, the window the app runs in. On a Mac, the app needs macOS 13 or newer.

To get a normal app you can keep in Applications or on the desktop:

    npm run app

It makes the app for the computer you run it on and says where it put it.

## Bring your storage

The first screen lists what it finds on your computer. Tick as many as you like; they all go on one wall.

| Your documents are in | How they get on the wall |
| --- | --- |
| iCloud Drive, Dropbox, OneDrive, Google Drive | Tick it. The wall reads the folder that its app keeps on your computer |
| Any folder, drive or stick | Tick it, or pick it with **A folder** below the list |
| Amazon S3, Google Cloud Storage, Cloudflare R2, Backblaze B2, MinIO, or anything else that speaks S3 | **A bucket**, with an access key |
| Nextcloud, Synology, or any other WebDAV server | **A server**, with your name and an app password |
| Google Drive, OneDrive, SharePoint, Dropbox, Box and some seventy more, without their own app | Set it up once in [rclone](https://rclone.org) (`rclone config`), and it is in the list. Tick it |

To add one later or take one off, click the name of the wall at the top and choose **Storage on this wall**.

- Files stay where they are and keep being the real thing. There is no import. What changes there, in any program, changes on the wall.
- Everybody who opens a shared folder has a wall of their own there. On your second computer FileWall asks once which of the walls there is yours, and from then on both follow each other. The layout is in a hidden `.wall` folder at the top of the storage. Earlier versions and open suggestions lie in one beside the documents they are about, so the people who can read them are the people who can open that folder.
- When an agent has to ask first, what it wants to change waits under **Suggestions** until you accept it or turn it down. The file stays as it is until then.
- On a Mac, iCloud Drive includes what Finder shows in it: the folders of Pages, Obsidian and other apps, and Desktop and Documents if you keep those in iCloud.
- Files that are only in the cloud are listed, and fetched when you open them.
- Google Docs are only links in a Google Drive folder. To have their pages, open Google Drive in the browser, download the folder, and add what you get. Google turns everything into Word, Excel and PowerPoint files on the way.
- One storage can put up to 250,000 files on the wall. Tested with 210,000 on a laptop from 2017: the wall was up after about 12 seconds, and a search took less than one. The wall notices how fast a computer is and draws accordingly.
- If a connection breaks in the middle of a file, FileWall fetches the file again by itself, up to three more times. A large file may take as long as it needs.

In the web app you can open buckets and servers from any device. A folder on the computer needs Chrome or Edge.

## What you see

| | |
| --- | --- |
| You can write in | Word (`.docx`), Markdown, plain text, Fountain screenplays |
| Shown page by page | PDF, Pages, old Word files (`.doc`) back to Word 6, RTF, OpenDocument text, EPUB, web pages, Final Draft scripts, letters saved from a mail program (`.eml`, `.msg`), code and data files |
| Shown as sheets or slides | Excel, Numbers, CSV, PowerPoint, Keynote, old and new, and OpenDocument sheets, slides and drawings |
| Shown as texts, in the order of the binder | Scrivener projects |
| Shown as pictures | Photos, SVG. HEIC photos from an iPhone appear in the desktop app on a Mac or a Windows PC, if they are in a folder on that computer |
| Shown as a card | Everything else, such as films and sound. A button on the card opens it in its usual app |

In the desktop app, files that can only be read here have a button for their usual app. What you save there turns up
on the wall by itself, also when the file came from a bucket or a server. In the web app the button downloads a copy,
and changes to that copy don't come back.

They come close to how their own programs show them: pages of the right size, headers, footnotes and page numbers,
tables, charts, shapes and pictures. Fonts that aren't on your computer are replaced by ones that take up the same
room, where there are any.

**Other ways to look.** The button next to Find lays the same files out by date or by kind, or shows only the
PDFs, only the spreadsheets and so on. Your own arrangement comes back exactly as you left it.

**As a list.** Press **L** and the wall becomes a plain list with name, folder, kind, date and size, which you can sort. What
you open from it brings you back to it.

**Several at once.** Shift and drag, or Cmd/Ctrl and click, selects several documents. A bar offers what you can do with
all of them: group, share as a view, move to the trash.

**Long documents.** Click the title of a document to select it, press **U**, and every page is spread out side by side: a whole novel at a glance. Zoom in on any
page and write there.

## Find

Find looks through names, folders and the text of your documents, on all your storages at once. Very large files, scans
and files that are still only in the cloud are found by their name. Matches light up on the wall while you type. From far away, the color shows how many files in each spot have the word, and each area says how many it
has. Sort by date or kind while searching, and the same files gather in other places. **Show only these** keeps just what
was found on the wall, and **As a list** shows each document with the line that matched.

| Type | To find |
| --- | --- |
| `salt harbour` | Both words, in any order. Each is found by its beginning. `cafe` finds café |
| `"salt harbour"` | Exactly these words |
| `salt OR pepper` | Either |
| `salt -draft` | Salt, without the documents that say draft |
| `/PO-\d{4,6}/` | A regular expression. `/po-\d+/i` ignores capitals |
| `in:Contracts` `kind:pdf` `name:offer` | Only in a folder, of a kind (or an ending such as `docx`), or by name. With a space it goes in quotes: `in:"Old contracts"` |
| `after:2025-03` `before:2026` `changed:30d` | By when the file was last changed: from March 2025 on, before 2026 began, in the last 30 days |
| `-in:Archive` `-kind:sheets` | Everything else. A minus works in front of each of these |
| `case:yes` `words:whole` | Capitals and accents matter; whole words only |

Everything can be combined: `rent OR lease in:Contracts kind:pdf after:2025 -draft`. The button at the end of the search box
has menus for folder, kind and time, and switches for capitals, whole words and regular expressions, so you hardly have to
type any of this. A regular expression can't freeze the app, however it is
written. Agents search in the same language.

## Share a view

Point FileWall at the folder your company or your group already shares, lay out what matters for one purpose, and save that as a view: the papers for a board meeting, where a new colleague should start, every open contract.

1. Select documents, right-click and choose **Share as a view**. Or open the menu beside Find and choose **Share a view** to take what the wall shows now, or everything that fits a rule such as `pdf, in Contracts`.
2. The view is saved as a file, `Board pack.wall`, in a folder you choose. Whoever can open that folder finds the view in the same menu, and as a window on the wall.
3. They see your arrangement of the documents they can open. For the others there is an empty outline without a name, unless you choose to write the names in.

A view gives nobody access. Your storage decides who may open what, with the rights that are set there, and FileWall shows each person what they can open anyway. In a view you made on this computer, what you move is saved for everyone right away. In any other view it is only for you, until you choose **Save for everyone**. A file that you may only read says so, and what you wrote can be saved as a file of your own.

[Who can see what](LIMITS.md#sharing-who-can-see-what) has the details, and it's worth reading before you share something confidential.

## Make it yours

Out of the box it is a plain, quick file browser. From there it goes as far as you like. Click the name of the wall and choose **Look** or **Shape**:

- **Looks** change colors, type, spacing and the shape of windows.
- **Setups** are looks with rules, such as "films become cases on a shelf" or "pictures become cards in a binder". Several come with the app.
- **Things and backdrops:** a file can be a case, a book, a framed print or a card. Its area can be a shelf, cork, wood or metal, and it can close to a row of spines.
- **Outlines:** any window can be an oval, a stamp, a torn page, a puzzle piece or a path you draw. It is one value that stays with the document.

A look or a setup is one small text file. Share it, change it by hand, or ask an agent to write one.

## With an agent

FileWall has a door for agents that speak MCP, such as Claude. It is off until you turn it on in the desktop app: click the name
of the wall, choose **Agents** and switch on **Let agents in**. You choose what an agent may do: only look, ask before each
change, or change files. It can search and read, write Markdown and text files (Word files it can only read), arrange
windows and change how the wall looks. It can save a view for others. It can't delete a file, leave the folders on the wall or see hidden files. Every change it makes is listed, and changes to files can be undone.

## Your own cloud

If you want, the same wall is also on the web, for your phone and your other computers. That half is one small server
with the web app in it. It runs wherever you like, and the project never holds your documents.

| Where | How |
| --- | --- |
| A computer or a box at home | `npm run serve`, then http://localhost:5180. Or `docker compose up -d --build`, then http://localhost:8080. Both answer only on that computer, until you put something with `https` in front, such as a tunnel or a reverse proxy |
| A rented server with an address of its own, at any provider | `DOMAIN=wall.example.com docker compose --profile https up -d --build`. It gets its certificate by itself |
| A host for containers that also gives them a disk, such as Fly.io, Railway or Render | Let it build the `Dockerfile`, open port 8080 and give it a disk at `/data` |
| Cloudflare | `npm run cloud`. There is no server to look after, and small walls fit into what is free |

Each of them makes a key the first time and prints it. With Docker, `docker compose logs filewall` shows it, and on a host
it is in the log. In the desktop app, click the name of the wall, choose **Cloud**, and enter the address and the key. On
your phone or any other computer, open the address and enter the key.

- Your computer reads the files and sends their words and a rough picture of each first page along, so Find and the map work on the phone without fetching everything.
- Files that are still only in iCloud, Dropbox or another service aren't copied to your own cloud, and are missing on the phone, until you have opened them on the computer.
- Anyone with the key can read, change and delete everything in this cloud, and in the buckets and servers you connected there. Keep it in a password manager. To choose it yourself, set `WALL_KEY` to at least 20 letters. With Docker Compose that is the `environment` line in `compose.yaml`, and for Cloudflare the file `.wall-key`.
- For a new key on a server, delete the file `key` in the data folder and start again, or set another `WALL_KEY`. Every device then has to enter the new one.
- On a server, everything lies in one folder, `filewall-data` beside the source or the volume `filewall` in Docker: a SQLite file for each wall, and the documents. It has to be a disk that stays, and one machine, not several at once.
- For a backup, stop the server and copy that folder. With Docker that is `docker compose stop`, then `docker compose cp filewall:/data ../filewall-backup`. After you have put a backup back (`docker compose cp ../filewall-backup/. filewall:/data`), start once with `npm run serve -- --restored`, or `docker compose run --rm filewall --restored`, and every device compares everything again. Once it says that it is running, stop it with Ctrl+C and start as usual.
- The address has to begin with `https`. Without it neither a browser nor the desktop app lets you sign in, because your key would travel in the open. Hosts and the `https` line above take care of that. `localhost` works without.
- On Cloudflare, R2 has to be switched on once in the dashboard, which asks for a payment method. `npm run cloud` again updates it. With `npm run cloud -- --new-key` the wall gets a new key, which every device then has to enter. Connected storages stay as they are.
- There are two keys, one that lets devices in and one that locks the passwords of connected storages. They lie in `.wall-key` and `.lock-key` beside the source for Cloudflare, and in `key` and `lock-key` in the data folder of a server. Keep a copy of both somewhere safe.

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
| Wall or list | L |
| Copy from a PDF | Click the page to read it, then select the text with the mouse |
| Move a window or a group | Drag its title |
| Show more pages | Drag the bottom edge, or U for all of them |
| Minimize or group | Click the title to select the window, then M, or Cmd or Ctrl+G |
| Rename | Double-click the title |

Press **?** in the app for the rest. Under Shortcuts you can also choose whether the wheel zooms or moves.

## What it does with your files

- Every save in FileWall keeps the version before it. Right-click a window, then **Earlier versions**. What another program saves over a file in a folder isn't kept.
- If a file changes in two places at once, both versions stay on the wall, side by side.
- Removing a window moves its file to the trash of your computer. In a bucket, on a server, in a folder opened in the browser or on a drive without a trash, it goes into the hidden folder `.wall/trash` beside where it was. In a shared view the file stays, and only leaves the view.
- If your own cloud has a copy and more than 20 files are suddenly gone from the folder, FileWall asks before it deletes them there.
- If a drive is unplugged or a server can't be reached, its windows stay until it is back. The same goes for a folder that can't be read just now, and FileWall says which one it is.
- Files that could be programs are shown, and before one in a folder is opened you are asked. From a bucket or a server, the desktop app doesn't open them at all.
- A file that you may only read isn't touched. On a Mac, a save keeps the rights that were set on the file. On Windows and on network drives, rights that were set on a single file may be lost.
- Keys and passwords are locked with your computer's keychain, or in your own cloud. They are never shown to the browser again. On a computer without a keychain, as with some Linux systems, they last until you quit.

## Where it ends

250,000 files in one storage, writing only in Word, Markdown and text, one key for a cloud wall, no text recognition: [LIMITS.md](LIMITS.md) lists what FileWall can't do, how large it can get and what nobody has tried yet.

## Changing the code

    shared/    the lattice, the readers for each kind of file, and one engine for every kind of storage
    src/       the wall itself, the same code on the desktop and on the web
    desktop/   the desktop app: folders, reading in the background, sync, the window
    cloud/     the web half: api.ts and room.ts are the same everywhere, server.ts runs them on any computer, worker.ts on Cloudflare
    blood/     the parts written in Blood, and the WebAssembly they become
    test/      the tests

`src/pages/` draws each file once as light, still pages and keeps them on the device: `flow-pages.ts` sets running
text on sheets of paper, `sheet-pages.ts`, `slide-pages.ts` and `odp-pages.ts` draw spreadsheets and slides, and
`shapes.ts` and `chart.ts` what lies on them. From far away the wall is a
map drawn on one canvas, and real pages take over when you come closer. The live editor opens only over the page
you click.

`npm run check` looks for mistakes in the code and `npm test` runs the quick tests. Two more drive the real app and need
`npm run build:desktop` first:

    node --test test/storage.test.ts test/app.test.ts

They test the web half as well if it is running in another window: `npm run web`, with a `WALL_KEY` in `.dev.vars`, or
`npm run serve`. Give the tests the same `WALL_KEY`, and as `WALL_URL` http://127.0.0.1:5178 for the first or
http://127.0.0.1:5180 for the second.

To include a real bucket and a real server, start [rclone](https://rclone.org) as the first lines of
`test/place.test.ts` show.

The Word editor is [docx-editor](https://www.docx-editor.dev) (Apache 2.0). PDFs are drawn by pdf.js.

## License

[Apache 2.0](LICENSE). The parts made by others are in [LICENSES.md](LICENSES.md). To change something, start with
[CONTRIBUTING.md](CONTRIBUTING.md). To report a security problem, see [SECURITY.md](SECURITY.md).
