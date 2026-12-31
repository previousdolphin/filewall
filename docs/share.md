# Share a view

Save an arrangement of documents for others to open. They see the files they are allowed to open anyway, and nothing more.

You need a folder that the others can open too, for example in Google Drive, in SharePoint or on a network drive. [Put it on your wall](storages.md) first.

## Save a view you laid out by hand

1. Select the documents. Hold `Shift` and drag around them, or hold `Cmd` (`Ctrl` on Windows and Linux) and click one after the other.
2. Right-click one of them and choose **Share as a view**.
3. Give it a **Name**, such as `Board pack`.
4. Under **Keep it in**, choose a folder. Whoever can open that folder can open the view.
5. Fill in **Your name, for the others** and, if you like, **A note about it**.
6. Click **Save the view**. It opens, and **My wall** at the top left brings you back.

The view is a small file, `Board pack.wall`, in the folder you chose. The documents stay where they are.

<!-- picture: team-d | A shared folder with 18 documents selected, and the panel Share a view beside it with a name, a folder, the name of the person and a note filled in -->

To take everything a search found, or the whole wall, select nothing. Open the menu beside Find, which says **By folder** at first, and choose **Share a view**. To add to a view that exists already, choose it under **Put them in**. The documents hang below the others there, for everyone right away.

## Save a view that fills itself

1. Open the menu beside Find and choose **Share a view**.
2. Under **What is in it**, choose **Everything that fits, now and later**.
3. Write what has to fit. The line below says how many documents that is right now.
4. Fill in the rest as above and save.

| Write | For |
| --- | --- |
| `pdf` | One kind. The others are `writing`, `sheets`, `slides`, `pictures`, `media` (sound and film), `code` and `other` |
| `ends docx` | An ending. `ends doc docx` takes either |
| `in Contracts` | Every folder of that name and the folders in it. `in Contracts/2025` works too |
| `named signed` | A piece of the name. It takes `unsigned` as well, unless you add `not named unsigned` |
| `not in Archive` | The opposite. `not` works in front of each of these |
| `all` | Everything |

With commas between them, all have to fit: `pdf, in Contracts, not named draft`. Capitals don't matter, and the storage itself doesn't count as a folder. The rule looks through the whole storage the view is kept in, and no other. It can't look for dates or words in the text.

## Open a view somebody shared

1. Put the shared folder on your wall. Take the same folder as the others and not one inside it, or a rule such as `in Contracts` finds nothing there.
2. Open the menu beside Find and pick the view near the end, marked "shared view". The menu lists twelve at most, and each view is also a window on the wall.
3. Click its name at the top to read the note, who made it, and how many of its documents you can't open.

<!-- picture: share-d | The view Board pack, opened by somebody else. Its documents hang in groups such as Read these first, The numbers and Signed. In the group For the office there are three empty outlines that say You can't open this one -->

## Know who sees what

A view gives nobody access to a file. Google Drive, SharePoint or your server decides that.

| Somebody who | In a view laid out by hand | In a view that fills itself |
| --- | --- | --- |
| can open the document | sees it where you put it | sees it |
| can't open the document | sees an empty outline without a name | sees nothing of it |
| can't open the folder with the view | doesn't see the view | doesn't see the view |

If somebody moves a document in a view that fills itself and saves that, people who can't open it see an outline there too.

Whoever can open the view can read its name, its note, its rule, your name, the names of its groups, and how many documents it holds. A group is called like its folder until you rename it, so check those names before you share.

## Write the names on the empty places

In a view laid out by hand, check **Names on the empty places** before you save. Later, click the name of the view at the top, then **Change what it says**, **Names on the empty places** and **Write the names in**.

Everyone who can open the view, now or later, can then read the names of all its documents. Earlier versions of the view may keep them after you turn it off.

## Change a view

| You are in | What you move |
| --- | --- |
| A view you made on this computer | Is saved for everyone right away |
| Any other view | Is only for you, and forgotten when you close FileWall, unless you choose **Save for everyone** |
| Any other view, after **Save for everyone** | Is saved for everyone too, until you go back to your wall |

Click the name of the view for **Forget my changes** and **Keep a copy of my own**. Whoever may change files in the folder can change the view for everyone.

- `Delete` takes a document out of the view. The file stays.
- Renaming a document in a view renames the file.
- To get rid of a view, go back to your wall and move its window to the trash.

## Start your own wall in a shared folder

If others have arranged the folder before you, FileWall asks **Is one of these you?**

- If one of them is you on another computer, pick it, and both computers show the same wall.
- If not, choose **Start my own wall**. You begin with the latest arrangement, and what you move changes nobody else's.

You can answer later under **Storage on this wall**, but an answer can't be changed.

## Work in a folder you may only read

You can look, search and arrange, but your arrangement stays on your computer. You can't leave views there, and your agent can't leave suggestions. **Keep a copy of my own** needs a folder in the same storage that you may write to.

In a shared drive of Google Drive, contributors can only read on a computer, even if they can add files in the browser.

## Know what others can read in the hidden folders

FileWall keeps its notes in hidden folders called `.wall`. Whoever can open the folder around one can read them.

| In `.wall` | What it tells |
| --- | --- |
| `layout`, at the top of the storage | Your name if you gave one, your computer's name, how many documents you can open there, where they hang and when you moved them. Also the names of groups whose files have no folder in common. No file names |
| `names`, beside the documents | What you called your groups |
| `versions`, beside the documents | Earlier versions, with text that was taken out since |
| `proposals`, beside the documents | Suggestions and the answers to them, also the ones that were turned down |
| `trash`, beside the documents | Deleted files, on storages without a trash of their own |

If a file is shared with fewer people than its folder, everyone in the folder can still read its earlier versions. The search index stays on your computer, and goes to [your own cloud](server.md) if you have one.

## What it doesn't do

- There is no link to send. People need access to the folder, and FileWall.
- An empty outline can't say why it is empty. Not shared, moved and deleted look the same.
- Nobody checks the name on a view.
- A view laid out by hand holds up to 20,000 documents.
- Shared folders were tested on one computer, not with real shared accounts of Google Drive, OneDrive, Dropbox or iCloud. [More about sharing](../LIMITS.md#sharing-who-can-see-what)

Next: [Your wall on a phone](server.md), [Let an agent work on it](agent.md)
