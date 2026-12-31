# Looks and rules

Change how your wall looks, decide what your files turn into, and pass that on as one small file.

## Choose a look

1. Click the name of the wall at the top left and choose **Look**.
2. Click a card. Your files and your arrangement stay as they are.

The looks under **Colors and type** change only the surroundings. Those under **Setups** also have rules for your files:

| Setup | What it does |
| --- | --- |
| Video shop | Pictures, films and sound become cases on a shelf |
| Library | Texts and PDFs become books, pictures hang in frames |
| Law desk | Papers lie on a desk, those with "signed" in the name on leather |
| Writer's room | Pages are pinned to cork, PDFs are paperbacks on oak |
| Listening room | Sound, films and pictures become records |
| Gallery | Pictures and films hang in frames on a white wall |
| Card binder | Pictures become trading cards in the pockets of a binder |

**Automatic** follows the light or dark setting of your computer, **Light** and **Dark** don't. Some looks have only one of the two.

`Shift+Cmd+L` (`Ctrl+Shift+L` on Windows and Linux) brings back Paste-up, the look FileWall starts with.

<!-- picture: shop-wide-d | The look Video shop: posters of silent films as cases on three shelves, with the yellow signs Adventure, Comedy and Horror above them -->

## Change it with the controls

The controls are below the cards. Four colors are enough, and the ones under **More colors** follow from them. If some text is hard to read, a warning says so. **Make it readable** then replaces your colors for text and buttons.

Change a look that came with FileWall, and you get a copy under **Yours**, such as My Newsprint.

## Decide what your files turn into

1. Under **What becomes of which files**, choose **Add a rule** and click the new line.
2. Under **Files**, choose which ones.
3. Set what you want from the rule and leave the rest at **Not said here**.
4. A new rule stands last. If an earlier one gets in its way, click **Move up**.

| Menu | What it sets |
| --- | --- |
| **Look like** | An ordinary page, a thing such as a book, or an outline |
| **Surface** | Glossy, matte and so on, for things |
| **Up close** | Whether a thing turns into its page when you come near |
| **Behind them** | The backdrop of the group |
| **Closed, a group is** | What the group becomes when you [close it](arrange.md#close-a-group-into-a-box) |

Each part comes from the first rule that fits and says something about it. One can make a book of a file, and a later one put the shelf behind it.

A group gets a backdrop or a closed form when the rules say the same for more than half of its documents.

## Give one document its own shape

1. Right-click its title and choose **Shape**.
2. Pick an outline, or something under **Or a thing**.

This wins over every rule. **Plain** makes it an ordinary page, whatever the look says. **Take the shape off** or **Back to the shape all others have** lets the look decide again.

If nothing is selected, the panel changes the look, for all documents without a shape from you or a rule.

For a group, right-click its name and choose **Backdrop and closed view**. A picture from your wall works as a backdrop too.

## Cut several files into a puzzle

1. Put the files in one [group](arrange.md#make-a-group-and-name-it), so that they touch.
2. Right-click the name of the group and choose **Select its documents**.
3. Right-click one of them, choose **Shape** and click **Puzzle**. Where two of them touch, one gets a tab and the other a hole.

The pieces keep their outlines when you move them. Click **Puzzle** again for new ones.

<!-- picture: wave-puzzle-d | Hokusai's Great Wave made of sixteen files in four rows, cut like puzzle pieces that fit into each other -->

## Draw an outline

In the **Shape** panel, open **Draw your own**, paste an SVG path and click **Use it**. `0 0` is the top left corner of the window and `100 100` the bottom right:

```text
M0 10 L100 0 L95 100 L5 90 Z
```

`M`, `L`, `H`, `V`, `Q`, `T`, `C`, `S` and `Z` work, arcs (`A`) don't. The path may reach out of the window, from about -20 to 120, and covers its neighbors there.

## Share a look

1. In **Look**, choose **Save it as a file**. You get `Reading room.filewall-look.json`, for example.
2. The other person chooses **Open a file** in the same place, sees the look on their own wall, and clicks **Keep it** or **Undo**.

The file has the names of folders in your rules, but no shapes or backdrops that you set by hand. Looks are kept on each computer and in each browser, so a second one needs the file too.

## Ask an agent for a look

If your agent is [connected to FileWall](agent.md), tell it what you want: "Make my wall look like a reading room at night, with my PDFs as books." The look appears on your wall, and you keep it or not.

With any other, choose **Copy the instructions**, paste them into the chat and finish the last sentence. Paste the answer into the box **A look, or CSS**.

## Write a look as JSON

1. In **Look**, choose **Show this look as code**. It appears in the box **A look, or CSS**.
2. Change something. The wall follows when you stop typing.
3. Click **Keep it** at the bottom of the window, or **Undo**.

Every field may be left out:

| Field | What it takes |
| --- | --- |
| `name`, `by` | What the look is called and who made it |
| `light`, `dark` | Colors for day and night. If there is only one, it is used for both |
| `font` | `archivo`, `system`, `serif`, `mono`, `round`, or the name of a font on your computer |
| `size` | Text in bars and menus, 12 to 18. Usually 13 |
| `corner` | Round corners, 0 to 18. Usually 0 |
| `line` | Thickness of lines, 0 to 4. Usually 1 |
| `shadow` | Depth of shadows, 0 to 1. Usually 0.4 |
| `pattern` | On the wall: `plain`, `grid`, `dots`, `lines`, `weave`, `checker` |
| `bar` | `top` or `bottom` |
| `shape` | A shape or thing for documents that no rule speaks about |
| `near` | `page`: things turn into their pages when you come near |
| `set` | A backdrop for groups that no rule speaks about |
| `closed` | A closed form for groups that no rule gives one |
| `rules` | A list of up to 24 rules |
| `css` | Up to 40,000 characters, see [below](#add-css) |

Colors are written `#0a6c9b` or `#fff`. The first four are enough:

| Color | What it is for |
| --- | --- |
| `board` | The wall behind the pages |
| `bar` | Bars, panels and menus |
| `ink` | Text and icons |
| `act` | Buttons, links and what is selected |
| `onAct` | Text on a button |
| `soft` | Quieter text |
| `hair` | Thin lines |
| `guide` | Guides while you move something, and the pattern |
| `lit`, `hot` | What Find found, and the match you are at |
| `red` | Warnings |
| `paper` | The strip with a page's title. Has to be light |
| `print`, `printSoft` | Text on that strip, and quieter text |
| `night` | The wall while you search |

## Write a rule

A rule has a `when` and at least one of the others:

| Field | What it takes |
| --- | --- |
| `when` | Which files |
| `as` | `plain`, a shape or a thing |
| `near` | `page`: the thing turns into its page when you come near |
| `behind` | A backdrop, or `none` |
| `closed` | A closed form |

`when` takes the same words as [a view that fills itself](share.md#save-a-view-that-fills-itself), for example `all`, `pictures`, `ends mp4 mkv`, `in Contracts` or `named signed, not named unsigned`.

**Things**, for `as`, `shape` and `closed`:

| Write | You get |
| --- | --- |
| `case`, `steel`, `tape` | A film case, one of printed metal, a video tape in its white box |
| `book`, `paperback` | A hardback, a soft cover |
| `sleeve` | A record, half out of its sleeve |
| `frame` | A picture frame with glass |
| `card`, `deck` | A trading card in a clear sleeve, a stack of them |
| `box` | A cardboard box with a label |
| `card foil`, `case matte` | The same with a surface: `gloss`, `matte`, `satin`, `metal` or `foil`. Not for the box |

The first page, or the picture itself, becomes the cover.

**Shapes**, for `as` and `shape`:

| Write | The number after it |
| --- | --- |
| `oval`, `circle`, `arch`, `hexagon`, `diamond` | None |
| `round 12` | How round, 1 to 50 |
| `torn 5 15` | How deep, 1 to 20. Then the sides, added up: 1 top, 2 right, 4 bottom, 8 left |
| `stamp 3` | Size of the holes, 1 to 10 |
| `pinned 5` | How much of the wall shows around a sheet that hangs a little crooked, 1 to 12 |
| `ticket 9` | Size of the bites, 2 to 30 |
| `cut 14` | How much of the corners is gone, 1 to 50 |
| `blob 18` | How uneven the pebble is, 1 to 40 |
| `star 12` | Points, 4 to 24 |
| `jigsaw -50 50 50 -50` | Top, right, bottom, left. 50 is a tab in the middle of that side, -50 a hole, 0 is straight. `25,-75` puts two on one side |
| `path M0 10 L100 0 L95 100 L5 90 Z` | An outline of your own |

Without numbers you get the ones shown here.

**Backdrops**, for `behind` and `set`:

| Kind | Write |
| --- | --- |
| Shelves | `shop`, `oak`, `walnut`, `rosewood`, `ply`, `loft`, `concrete`, `marble`, `steel`, `velvet`, `night` |
| Walls and tables | `brick`, `plaster`, `linen`, `desk`, `leather`, `cork`, `binder` |

**Closed forms**, for `closed`:

| Write | The closed group is |
| --- | --- |
| `spines` | A row of spines on the shelf |
| `box` | One box with a label |
| `case` | One cover for all of them |
| `deck` | A stack of cards. A file whose name begins with Back lies on top |
| `book` or any other thing | That thing, with the name of the group |

## Copy one of these

Paste one into **A look, or CSS** and change the names of the folders to yours.

A law desk. Signed papers lie on leather, pictures on cork, everything else on the desk:

```json
{
  "name": "Case files",
  "light": { "board": "#cfd4d1", "bar": "#f5f4ef", "ink": "#1d2622", "act": "#1f5a46" },
  "font": "serif",
  "closed": "box",
  "rules": [
    { "when": "named signed, not named unsigned", "as": "pinned 3", "behind": "leather" },
    { "when": "pictures", "as": "pinned 5", "behind": "cork" },
    { "when": "all", "as": "pinned 3", "behind": "desk" }
  ]
}
```

A video shop. Posters in the folder Films become cases, sound and films become tapes:

```json
{
  "name": "Friday night",
  "dark": { "board": "#241a36", "bar": "#1a1228", "ink": "#f6eefc", "act": "#ff6f91" },
  "corner": 6,
  "shadow": 0.6,
  "rules": [
    { "when": "pictures, in Films", "as": "case", "behind": "shop", "closed": "spines" },
    { "when": "media", "as": "tape", "behind": "shop", "closed": "spines" }
  ],
  "css": ".label .group { background: #ffdf5a; color: #241a36; padding: 4px 16px; border-radius: 5px; text-shadow: none; }"
}
```

A card binder. The first rule adds the shimmer, the second the pocket behind the card:

```json
{
  "name": "Binder",
  "dark": { "board": "#14161b", "bar": "#1b1e25", "ink": "#eef0f4", "act": "#e7b84b" },
  "corner": 8,
  "rules": [
    { "when": "pictures, named foil", "as": "card foil" },
    { "when": "pictures", "as": "card", "behind": "binder", "closed": "deck" }
  ]
}
```

A gallery. Come near, and a frame turns into the bare picture:

```json
{
  "name": "White room",
  "light": { "board": "#e9e8e5", "bar": "#ffffff", "ink": "#1b1b1b", "act": "#1b1b1b" },
  "line": 0.5,
  "shadow": 0.3,
  "rules": [
    { "when": "pictures", "as": "frame matte", "near": "page", "behind": "plaster" }
  ]
}
```

A quiet one, with the bar at the bottom:

```json
{
  "name": "Quiet",
  "light": { "board": "#eeeeec", "bar": "#fafaf9", "ink": "#2b2b2b", "act": "#3d5a80" },
  "dark": { "board": "#1c1d1f", "bar": "#26282b", "ink": "#e4e4e2", "act": "#9dbbe0" },
  "font": "system",
  "line": 0.5,
  "shadow": 0.1,
  "bar": "bottom"
}
```

## Add CSS

You can also paste CSS alone into the box, and it goes on top of the look that is on. These names stay the same from version to version:

| Name | What it is |
| --- | --- |
| `.board` | The wall |
| `.win`, `.strip`, `.title` | A page, the strip above it, the title on the strip |
| `.label` | Names of groups and folders |
| `.bar`, `.bar .name`, `.bar .add` | The bar, the wall's name, the **Add** button |
| `.find`, `.results` | The search box and what it found |
| `.zoom`, `.minimap` | The zoom buttons and the small map |
| `.menu`, `.panel`, `.notices > div` | Menus, the panel at the side, messages |

The colors are there as `var(--board)`, `var(--bar)`, `var(--ink)`, `var(--act)`, `var(--soft)`, `var(--hair)` and `var(--guide)`. Pictures and fonts have to be in the CSS as `data:` addresses, because a look can't load anything. The pages of your documents can't be restyled.

## If something goes wrong

FileWall leaves out what it can't use and lists the reasons under the box. The rest of the look works.

| What happens | Why |
| --- | --- |
| "That isn't a finished look" | The JSON has a mistake, often a missing quote or a comma too many. The wall stays as it was |
| A rule is missing | Its `when` can't be read, or it doesn't say what to do |
| The 25th rule is missing | There can be 24 |
| "The CSS is longer than 40,000 letters." | The whole look is refused. Shorten it |
| A number was changed | It was out of range, so the nearest possible one is used |
| "text needs 4.5" | Two colors are too much alike. The look works, but is hard to read |
| "It wasn't shown, because its CSS hides the bar" | A look has to leave the bar visible and its buttons free |
| A rule fits and nothing changes | An earlier rule or a shape set by hand wins, or no more than half of the group agrees on the backdrop |

Next: [Let an agent work on it](agent.md), [Arrange, sort and list](arrange.md)
