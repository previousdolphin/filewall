# What FileWall can't do, and who can see what

FileWall is made to grow with what you have: from one folder on an old laptop to several storages with hundreds of
thousands of files. This page says where it ends today, so that you find out here and not in the middle of your work.

## How large it can get

| | |
| --- | --- |
| Files in one storage | 250,000. A wall can hold several storages. More than 250,000 files in all hasn't been measured |
| Measured on a laptop from 2017 | 210,000 files: the wall is up after about 12 seconds, a word is found in 0.55 to 0.75, or in 1.5 if it is in nearly every file, and moving about stays at 17 to 18 ms a frame. A search in the first seconds after the start takes about 3. While files are still being read for the first time, about 1,000 small ones a second, everything takes two to three times as long. 250,000 files take about 700 MB of memory |
| The first look at a very large storage | The app stands still for about 3 seconds while it takes everything in. After that it reads the words of the files in the background, while you work |
| Find | Up to the first 1.5 million characters of a document and the first 600 pages of a PDF. Files over a certain size aren't read for their words: 120 MB for PDFs and slides, 60 for `.docx`, 30 for `.doc`, 25 for plain text, 12 for spreadsheets, 4 for web pages, 3 for Markdown. On buckets and servers it is 8 MB at most. After row 1,500 of an Excel sheet only texts are found and no numbers, and in `.xls` and `.ods` nothing |
| Regular expressions | A pattern with a plain piece in it, such as `PO-\d{5}`, takes half a second to two seconds over 180,000 short texts, and one without about 4. A wall in the cloud looks for 8 seconds at most and then says how much of it was looked through |
| Pages drawn | 400 of a long text or an old `.doc`, 3,000 of a PDF, 300 slides, 40 of a web page or mail, and about the first 900,000 characters of an e-book. Of a workbook the first 20 sheets, with 1,500 rows and 200 columns each, on about 80 pages. A `.docx` has no limit on pages |
| Files that are drawn at all | Up to 400 MB for PDFs, 150 for slides, 120 for pictures, 80 for `.docx` and e-books, 25 for spreadsheets and plain text, 4 for web pages, 3 for Markdown. Larger ones hang there as a card. [What it can read](docs/formats.md) has the rest |

## What it doesn't do

- **Write in everything.** You can write in Word (`.docx`), and in Markdown, plain text and a few other text formats up to 3 MB. PDFs, spreadsheets, slides, old `.doc` files, mail, books and code are for reading, with a button that opens them in their usual app. In the web app that button downloads a copy, and what you change in it doesn't come back to the wall.
- **Merge.** Two people can't write in one document at the same time. If a file changed in two places, both versions stay on the wall and you decide. Nothing marks the differences between them.
- **Read what isn't on your computer yet.** Files that are still only in iCloud, OneDrive, Dropbox or Google Drive are found by name. Once they have been fetched, for example because you opened them, their words are read, their pages are drawn and your own cloud gets a copy.
- **Show every folder.** Hidden files and folders are left out, and so are those of the system and of programs, such as Library on a Mac, AppData and Program Files on Windows, and `node_modules`. Apps and libraries of photos, music or films hang there as one file each.
- **Read scans.** There is no text recognition, so the words in a photo or a scanned PDF can't be found.
- **Search by meaning, or guess what you meant.** Find takes words, phrases, either/or, exclusions, filters and regular expressions, but a typing mistake finds nothing, and "car" doesn't find "vehicle".
- **Every kind of regular expression.** Looking ahead or behind and referring back to an earlier group aren't there, because with them a pattern can take forever. `^` and `$` mean the beginning and the end of a line.
- **Select text everywhere.** In a page you are reading, text can be selected and copied with a mouse, not yet with a finger. In web pages and mail it can't be selected at all.
- **Play films and sound.** They hang on the wall and open in their usual program.
- **Read Google Docs.** In a Google Drive folder they are only links. The wall shows a card for them.
- **Sign in to Google Drive, OneDrive or Dropbox by itself.** It works with the folder that their own program keeps on your computer, or with what you have set up in rclone. A phone or a browser reaches them only through your own cloud.
- **Move files from one storage to another.** Do that in Finder or Explorer.
- **Run on a phone as an app.** The web app fits a phone and opens what is in your own cloud.
- **Open folders in every browser.** That takes Chrome or Edge on a computer.
- **Update itself.** The downloads aren't signed by Apple or Microsoft, and you fetch a new version yourself.

## Your own cloud

- A cloud wall has one key. Whoever has it can read, change and delete everything in that cloud, and in the buckets and servers you connected in the web app. What they delete stays on the computers that sync with it and have version 0.3.1 or newer, and what they change reaches those, with the version before kept. There are no accounts, no guests who may only read and no links to share. To show part of your documents to somebody, use a shared folder and a view.
- FileWall doesn't encrypt what lies there. Whoever runs that server or account can read your documents, their words and a rough picture of each first page. Only the passwords of connected storages are locked.
- Files over 95 MB aren't copied to it. The app says which ones.
- The cloud keeps every version it ever got, also of documents that were deleted, although the list of earlier versions gets sparser with age. If the server starts with `WALL_CLEARING=yes` in its environment, contents that nothing uses go after a day, and those of deleted documents after about a month. That part is new, so have a backup. `npm run cloud` doesn't set it for Cloudflare yet.
- To be rid of everything, start a new cloud, once a computer has all you want to keep. On a server, stop it and delete its data folder, which also holds the keys. On Cloudflare, delete the Worker `filewall` and the bucket `filewall-files`. Emptying only the bucket leaves the names and words of your documents behind.
- Deleting a file deletes one copy of it, on one computer or in the cloud. Nothing deletes it everywhere at once: to be rid of a file, delete it on each computer, and in the cloud too. FileWall warns before the last copy, as far as the cloud knows. It can't know about a file you deleted outside FileWall on a computer that hasn't synced since.
- It is on or off for the whole wall, not for one storage or single folders. Each storage becomes a wall of its own in the web app.
- To set it up you need this source code and a place to run it: a computer or a host with Docker or Node, or a Cloudflare account. There is no finished image to pull yet, and no hosted version by the project.
- On a server of your own it is one machine with one disk. It doesn't spread over several, and backups are up to you.

## Agents

- They work through the desktop app on the same computer, while it is open. They are off until you let them in.
- They can read Word files but not edit them, can create only Markdown files, text files and shared views, and can't delete anything.
- An agent that may read two folders can carry what it read in one into the other. Give it only what it needs.
- Suggestions can be answered only in the desktop app. Up to 200 can wait in one storage.

## Sharing: who can see what

FileWall never gives anybody access. Google Drive, your company's server or the folder on your computer decides who may
open a file, and FileWall works with what it gets.

- **Your wall is yours.** Everybody who opens a shared folder arranges it for themselves. Others can see that you use FileWall there, the name you gave, the name of your computer, how many documents you can open there and when you last moved something. Somebody who opens the folder for the first time starts from the arrangement that was changed last. After that FileWall doesn't show them yours, but it isn't locked either: it lies in the hidden `.wall` folder, without the names of files, and anybody who can write there can say "that's me". The names you gave to groups can be read by whoever can open the folder those documents are in.
- **A view is a file.** Whoever can open the `.wall` file can read its name, its note, its maker's name, its rule, the names of its groups and how many documents it holds, also those they can't open. A group is called like its folder until you rename it, so look at those names first.
- **What somebody can't open is an empty outline,** or is missing altogether if the view fills itself by a rule. The name isn't in the view, unless its maker wrote the names in. Somebody who knows the exact path can test whether it is in there. Names that were written in may live on in earlier versions of the view.
- **FileWall can't say why something is missing.** Not shared with you, moved and deleted look the same.
- **What FileWall writes about a document lies beside it.** Earlier versions and suggestions are in a hidden `.wall` folder in the same folder, so everybody who can open the folder can read them. That includes text that was taken out since, and files that are shared more narrowly than their folder. If a document moves, its earlier versions stay where they were. Suggestions that were turned down stay readable too, with the text they quote.
- **Hidden isn't locked.** Any program that shows hidden files shows those folders, and whoever can write in the folder can change or delete them.
- **Names are claims.** The name on a view or a suggestion is what somebody typed. Nothing checks it.
- **If you may only read a folder,** you can look, arrange and find. Your arrangement stays on your computer. You can't leave views there, and your agent can't leave suggestions.
- **Deleted isn't always gone.** On buckets, servers, rclone storages, in folders opened in the browser and on drives without a trash of their own, a deleted file goes to `.wall/trash` in the same folder. Nothing empties it, so it goes on taking room, and whoever can open the folder can still read it.
- **What your computer has read stays on it** after your access ends, and also after you take the storage off the wall. To be rid of it, quit FileWall and delete its data folder: `~/Library/Application Support/FileWall` on a Mac, `%APPDATA%\FileWall` on Windows, `~/.config/FileWall` on Linux. Your settings and saved keys go with it, and so does your arrangement of folders you may only read. In a browser, delete the data of the site.
- **Open a shared folder at the same place as the others.** A view laid out by hand works from any level. A rule such as `in Contracts` finds nothing for somebody who opened the folder Contracts itself. Earlier versions and suggestions are only shared between people who opened the storage at the same level.
- **Shortcuts in Google Drive aren't followed.** Put the folder they point to on the wall as a storage of its own. In Google Drive for desktop, people who may only comment or view can read but not save.

## What nobody has tried yet

- The way through rclone was tested with a folder standing in for a cloud, not with real accounts. A very large Drive may take long the first time, because rclone has to ask for one folder after the other.
- The server was tested in a container, once with its own certificate service, and with Node on a Mac, but not on each of the hosts the guide names. `WALL_CLEARING` has only been used in tests.
- Shared folders were tested with copies, stand-in servers and closed folders on one computer. Real shared accounts of Google Drive, OneDrive, Dropbox and iCloud weren't used.
- The Windows and Linux versions are built and their parts are tested, but nobody has worked with them for a day. The same goes for network drives. Ubuntu 23.10 and newer may keep the app from starting, because they restrict the sandbox it uses.
- On Windows and on network drives, saving may drop rights that were set on a single file and not on its folder.
- Pages were compared with LibreOffice, never with Word itself.
