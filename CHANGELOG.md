# What changed

Newest first. A release takes its text from here.

## 0.3.1

**Each copy of a file is deleted by itself.** If a folder is on your computer and in your own cloud, deleting a file in one place leaves the other copy alone. Cloud shows which files are in only one of the two, and brings them back or sends them up again with one click.

**A warning before the last copy.** Your cloud notes which computer has which file. If you are about to delete the only copy there is, FileWall stops first and says so. If the cloud can't be reached, it says that it can't be sure.

**A no is written down.** Suggestions you turned down stay in the history of the document, with what would have changed, and when and where you answered.

Also repaired:

- Two files that get the same name on two computers at the same moment settle on one name each.
- A file that another program has just written in keeps those words when it gets a new name.
- A file that moves to another folder stays the same document, whichever folder is looked at first.
- A file that Dropbox or a similar service brings at the same moment as your cloud is one file, not two.
- A file that is locked while it changes in two places is copied once, not at every try.
- Going back to an earlier version in the cloud isn't undone by a computer that still had the later one.
- The same cloud under a new address is recognized, so nothing is compared or listed as missing again.
- A file you open at the very moment it gets a new name opens.
- PDFs have their text again in Safari before 17.4.

**If you have a cloud,** update it first and then the desktop apps: `docs/server.md` says how. An app from before 0.3.1 can still sync with a new cloud. What it deletes stays in the cloud, and its copies aren't counted until it is updated.

To check a download, compare it with `SHA256SUMS.txt`.

## 0.3.0

The first public version, on December 31, 2026.
