# Find

Find a word, a number or a pattern in all your files at once, and keep what you found as a view.

## Look for a word

1. Press `Cmd+F` (`Ctrl+F` on Windows and Linux) or `/`, or click **Find on every page**.
2. Type. From the second letter on, matches light up on the wall.
3. Press `Enter` to go to the first match, and again for the next.
4. Press `Esc` to clear the search.

FileWall looks through names, folders and texts, in all the [storages](storages.md) on your wall. With several words, a document has to have all of them, in any order. Capitals and accents don't matter, so `cafe` also finds Café. A word is found by its beginning: `insur` finds insurance, and `surance` doesn't. In the names of files and folders, the middle of a word counts too.

The name of a folder finds the folder itself. For the documents in it, type `in:` and its name.

<!-- picture: find-d | A year of invoices in groups by month, with the pattern for amounts of four or more digits in the search box. 22 invoices stay bright, their amounts marked yellow, the rest is faded, and each month with a match has a yellow number -->

## Read what lights up

| You see | It means |
| --- | --- |
| A yellow mark on a page | A match |
| An orange mark | The match you are at |
| A faded document | Nothing was found in it |
| A yellow outline | The name matches, or the pages with the matches aren't drawn yet |
| A yellow number beside a folder | How many documents in it were found |
| `214 in 31 documents` | 214 matches. A `+` means there are more than were counted |
| A yellow glow | You are far away from a large wall. The brighter a spot, the more of the documents there match |

A [look](looks.md) can change these colors.

<!-- picture: big-find-d | A wall of many thousands of files from far away, in areas named after the years 1950 to 2021. The word harbour glows yellow in the sixties and the late nineties, and each year with matches has a number -->

## Go from match to match

`Enter` takes you to the next match, in the order of the wall, and `Shift+Enter` to the one before. The two arrows in the search box do the same.

The down key, or the button at the end of the box, opens the list of results. It has folders first, then names, then lines from the texts, best first.

On a wall with more than 400 files the list opens while you type, and the first `Enter` takes its top line. If that is a folder, you go to it and the search is cleared.

## Narrow it down with the menus

Click the button at the end of the search box.

- **Every folder**, **Every kind** and **Any time** each open a menu. They work without a word in the box too.
- **Aa** makes capitals and accents matter.
- `ab|` finds whole words only.
- `.*` takes what you type as a regular expression, without slashes around it. Conditions such as `in:` can't be typed then, so use the menus.

`Esc` clears the menus along with the words. The three switches stay as they are.

## Type a search with conditions

| Type | To find |
| --- | --- |
| `rent deposit` | Both words, in any order |
| `"notice in writing"` | Exactly these words, one after the other |
| `rent OR lease` | Either one. `OR` needs capitals |
| `rent -draft` | Rent, without documents that say draft in the text or the name |
| `in:Contracts` | Only in this folder and the folders in it. Two of them have to fit both |
| `in:"Old contracts"` | A folder with a space in its name |
| `in:Contracts/2025` | A folder inside another |
| `kind:pdf` | Only this kind. Two of them mean either |
| `name:signed` | Only names, not texts |
| `after:2025-03` | Changed in March 2025 or later. `since:` is the same |
| `before:2026` | Changed before 2026 began |
| `changed:2025` | Changed in that year, month or day |
| `case:yes` | Capitals and accents matter |
| `words:whole` | Whole words only |

You can combine all of these. A minus works in front of each one except the last two: `-in:Archive`, `-kind:pictures`, `-"first draft"`. With `OR`, the conditions count for both sides.

**Folders** are found by the beginning of their name, at any level, so `in:Contracts` also takes a folder called Contracts old. The menu **Every folder** takes exactly the one you choose.

**Kinds** are `writing`, `pdf`, `sheets`, `slides`, `pictures`, `media`, `code` and `other`. An ending such as `kind:docx` or `kind:eml` works too.

**Dates** are written `2025`, `2025-03`, `2025-03-14` or `today`. You can also count back in days, weeks, months or years: `changed:30d`, `after:6w`, `before:3m`, `before:1y`. The date is always the day the file was last changed, which can differ from the date in the document.

## Find a pattern

Put a regular expression between slashes. Add an `i` if capitals don't matter: `/po-\d{5}/i`. Patterns are looked for in texts and in file names.

| Write | For |
| --- | --- |
| `.` | Any character in the line |
| `\d` `\w` `\s` | A digit; a letter, digit or `_`; a space |
| `\D` `\W` `\S` | Anything else than these |
| `[abc]` `[a-z]` `[^a]` | One of these, a range, all but this |
| `*` `+` `?` | Any number, at least one, one or none |
| `{4}` `{4,}` `{4,6}` | Exactly 4, at least 4, 4 to 6 |
| `.*?` | As little as possible |
| `\b` | The edge of a word |
| `^` `$` | The beginning and the end of a line |
| `\p{Lu}` | A capital letter in any alphabet |
| `\$` `\.` `\/` | The character itself |

Groups and alternatives work as usual: `/(rent|lease) of \$\d+/`. These don't. The search box then says **Not a pattern yet**, and the list under it gives the reason:

| Not possible | The list says |
| --- | --- |
| `(?=a)` `(?!a)` `(?<=a)` `(?<!a)` | Looking ahead or behind isn't possible here. |
| `\1` `\k<name>` | Pointing back at an earlier group isn't possible here. |
| More than 1,000 characters | That pattern is too long. |
| Other letters after the slash, as in `/a/g` | Nothing. It is searched as ordinary text |

## Copy one of these searches

| To find | Type |
| --- | --- |
| Amounts of $1,000 or more | `/\$\d+,?\d{3}/` |
| The same, as in 1.250,00 | `/\d{1,3}(\.\d{3})+,\d\d/` |
| Order numbers: PO-20417, PO 20417, PO20417 | `/\bPO[- ]?\d{5}\b/` |
| One claim number, and none that is longer | `"2024-113"` |
| Dates such as 3/14/2025 | `/\b\d{1,2}\/\d{1,2}\/\d{4}\b/` |
| One day, written two ways | `"March 14, 2025" OR 2025-03-14` |
| A word, but not in drafts | `insurance -draft -in:Drafts` |
| A clause in the signed contracts | `"notice in writing" name:signed` |
| One supplier's invoices from 2025 | `Lowell name:invoice changed:2025` |
| Email addresses | `/[\w.+-]+@[\w.-]+\.\w+/` |
| A word typed twice | `/\bthe the\b/i` |
| Night scenes in a screenplay | `/^INT\. .*NIGHT$/` |
| Spreadsheets nobody changed in three years | `kind:sheets before:3y` |

## Keep what you found

The list under the search box has three buttons.

- **Show only these** clears everything else off the wall for now. To get it back, open the menu beside Find and choose **By folder, the way you left it**.
- **As a list** shows them in a table, with the number of matches and a line of text.
- **Select them** selects them, to group or share them.

To save the result for later or for others, choose **Select them**, then **Share** in the bar that appears, and [save it as a view](share.md#save-a-view-you-laid-out-by-hand). The view holds the documents that were found today. A view that fills itself can't look for words in the text.

## What it doesn't find

- **Words in a scan or a photo.** There is no text recognition. Both are found by their names.
- **Typing mistakes and synonyms.** `notce` finds nothing, and `car` doesn't find vehicle.
- **Texts of files that are only in iCloud, Dropbox or a similar service.** Such files are found by name until they have been downloaded.
- **The end of something very long,** and the text of very large files. [The sizes](formats.md#check-how-large-a-file-may-be) are different for each kind.
- **Everything, if the pattern is vague and the wall is in [your own cloud](server.md).** A search there stops after about 8 seconds and says "Only about 40% could be looked through in time." Add some plain text to the pattern, at least three letters in a row.

Next: [Arrange, sort and list](arrange.md), [Share a view](share.md)
