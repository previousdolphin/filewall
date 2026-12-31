# Write, and get old versions back

Edit a document on the wall, go back to an earlier version of it, and recover something you deleted.

## Write in a document

1. Click a page. It comes up to reading size, with the cursor where you clicked.
2. Type. Word files have a bar with fonts, sizes and formatting at the top.
3. Press `Esc`, or click **Wall** at the left end of the bar, to go back.

FileWall saves about a second after your last key, and every 15 seconds while you go on typing. The bar tells you where it stands:

| The bar says | It means |
| --- | --- |
| **Writing** | You typed something that isn't in the file yet |
| **Saving** | It is being written now |
| **Saved** | Everything is in the file |
| **Not saved** | It didn't work. FileWall keeps your words and tries again every few seconds |
| **Only reading** | This document can't be changed here |

`Cmd+Z` or `Ctrl+Z` takes back what you typed, as long as the document is open.

For a new document, press `N` on the wall. A Word file called `Untitled.docx` opens. It is in the folder of the document you selected, or else of the one nearest the middle of the screen. If you see the whole wall, it is at the top of the storage. To rename it, double-click its title on the wall.

<!-- picture: write-d | The minutes of a meeting open for writing, with the formatting tools in the bar, the word Saved at the right, and a budget and older minutes on either side -->

## Know what you can write in

You can write in Word files (`docx`), Markdown, plain text and screenplays in Fountain. [What it can read](formats.md#write-in-these) lists the endings and sizes. Everything else is for reading.

To change a file you can only read here, choose **Open in its usual app** in the right-click menu. What you save there [appears on the wall](formats.md#open-a-file-in-its-own-program) by itself.

## Go back to an earlier version

FileWall copies the old contents aside each time before it saves.

1. Right-click the document and choose **Earlier versions**. The list shows when each one was made and on which computer.
2. Click one to see its first page.
3. Click **Put this version back**.

What you had until then stays in the same list.

The newest 40 versions stay, and so does the file as it was before FileWall touched it. The others are thinned out with age:

| Age | What stays |
| --- | --- |
| Up to 2 hours | One for each minute |
| Up to 2 days | One for every 10 minutes |
| Up to 60 days | One for each hour |
| Older | One for each day |

What another program saves over isn't copied. You still need a backup.

## Get a version back without FileWall

Versions are whole files in a hidden folder beside the document. A wall that is only in [your own cloud](server.md) has no such folder.

1. Open the folder of the document and show hidden files: `Cmd+Shift+.` in the Finder, **View**, **Show**, **Hidden items** in Explorer on Windows 11, `Ctrl+H` in most file managers on Linux.
2. Open `.wall`, then `versions`. Each document has a folder named with letters and digits. The one you wrote in last has the newest date.
3. Inside are the versions, with names such as `1798724847383~a7937b64…~Studio%20Mac`. The first number is the time and the end is the computer. Ignore the small file called `first`.
4. Copy the one you want to another place, and give the copy the ending of the document, such as `.docx`. Then open it.

In the Terminal of a Mac, this lists all versions in a folder with readable dates:

```
cd ~/Documents/Letters/.wall/versions
for f in */[0-9]*; do t=${f#*/}; echo "$(date -r $((${t%%[^0-9]*} / 1000)) '+%Y-%m-%d %H:%M')  $f"; done | sort
```

On Linux, write `date -d @` in place of `date -r` and leave no space after the `@`.

If the document was moved to another folder, its older versions are still in the old one. Those from before FileWall 0.3 are in `.wall` at the top of the storage.

## Sort out a file that changed in two places

If somebody else saves the file while you are writing in it, both versions stay:

- Their version keeps the name.
- Yours becomes a new file right below it, such as `Letter (your edits, Dec 28 9.59 PM).docx`. You go on writing in that one.

When two of your computers change the same file and sync through your own cloud, the copy has the name of the computer: `Letter (Studio Mac, Dec 28 9.59 PM).docx`.

FileWall doesn't merge the two. Copy what you need into one and delete the other.

## Delete something and get it back

Select it and press `Delete`, or choose **Move to the trash** in the right-click menu. This moves the file itself. Where it goes depends on the storage:

| The file was in | Get it back from |
| --- | --- |
| A folder on your computer | The trash of your computer |
| A bucket, a server, an rclone storage, a folder opened in the browser, or a drive without a trash | `.wall/trash` in the same folder. Move the file out and remove the number in front of its name |
| Your own cloud, deleted in the web app | The message that appears: click **Put back** before you close it. Later, take it from a computer that syncs with this cloud: it still has its copy. If FileWall said before that this was the last copy, the message is the only way back |

If the folder is [in your own cloud as well](storages.md#know-which-copy-counts), this deletes only the copy you are looking at. The other one stays, and before the last one goes, FileWall asks. FileWall never empties `.wall/trash`. In a shared view there is **Take out** instead, and the file stays.

## If something goes wrong

- **"You can't change Letter.docx, so what you wrote isn't in it. Your words are still here."** You may only read this file. Click **Save as a new file**, and your text goes into `Letter, my version.docx` beside it.
- **"Not saved yet"** The disk is full, or the drive or server can't be reached. Leave the document open, and FileWall keeps trying.
- **"… was never saved to its file. It is still here."** FileWall was closed before it could save what you wrote. Click **Put it back**.
- **"Word can open this file, but the wall's editor can't yet, so it is only shown."** Choose **Open in its usual app** in the right-click menu.

Next: [Folders, clouds and servers](storages.md), [Let an agent work on it](agent.md)
