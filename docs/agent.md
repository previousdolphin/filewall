# Let an agent work on it

Claude Code or another agent can search, sort and write on your wall, within limits that you set.

You need the desktop app, and an agent that runs on the same computer and speaks MCP. An agent in a browser tab can't connect.

## Let agents in

1. Click the name of the wall at the top left and choose **Agents**.
2. Switch on **Let agents in**.

At first an agent may only look, but at everything on the wall. If some of that is private, [set the limits](#set-the-limits) before you connect one.

## Connect Claude Code

1. Under **Connect one**, choose **Claude Code** and click **Copy**.
2. Paste the line into a terminal, on Windows into the Command Prompt, and press `Enter`. You do this once, and it works in all your projects.
3. Start a new session of Claude Code while FileWall is open. The panel now says **Connected: Claude Code**.

The line contains the place where FileWall is on your computer. On a Mac it is usually this one:

```sh
claude mcp add --scope user filewall -- /Applications/FileWall.app/Contents/MacOS/FileWall --mcp
```

On Linux, after the [install line](install.md):

```sh
claude mcp add --scope user filewall -- ~/.local/share/FileWall/FileWall --mcp
```

On Windows it is longer, so copy it from the panel. If FileWall is in `C:\Apps`, it looks like this:

```text
claude mcp add --scope user filewall --env ELECTRON_RUN_AS_NODE=1 -- "C:\Apps\FileWall\FileWall.exe" "C:\Apps\FileWall\resources\app.asar\dist-desktop\bridge.cjs" "C:\Users\you\AppData\Roaming\FileWall" 1
```

## Connect another agent

**The Claude app:** under **Connect one**, choose **Claude**, then **Add FileWall to Claude**. Quit the Claude app and open it again.

**Any other:** choose **Others**, click **Copy**, and paste the text where your agent keeps its MCP servers. On a Mac it is:

```json
{
  "mcpServers": {
    "filewall": {
      "command": "/Applications/FileWall.app/Contents/MacOS/FileWall",
      "args": ["--mcp"]
    }
  }
}
```

If your agent has a form for this, fill in the same command and arguments, and on Windows the variable under `env`.

## Set the limits

Under **What they may do**, choose one of three levels:

| Level | What the agent can do |
| --- | --- |
| **Only look** | Search and read, take you to a document, show you a new look |
| **Ask me first** | Also suggest changes. You say yes or no each time |
| **Change files** | Also write, move and rename without asking |

Under **Where**, choose **Everything on the wall** or **Only some folders**. The list has your storages and the folders at the top of each. The first folder is checked for you, so see that it is the right one. Folders further down can't be chosen on their own. The agent can't find, read or change what you leave out.

Both settings take effect right away.

## Ask for something

Mention FileWall the first time, so that the agent looks there.

| Say | Level |
| --- | --- |
| "Look at my wall in FileWall and tell me what is on it." | Only look |
| "Which contracts can be ended with less than three months' notice? Show me the first one." | Only look |
| "List the Lowell invoices from 2025 with date and amount." | Only look |
| "Which files do I have twice?" | Only look |
| "What does the document I selected say about the deposit?" | Only look |
| "Put the three drafts of the lease side by side, oldest first." | Ask me first |
| "Give the files in Downloads names that say what they are." | Ask me first |
| "Set aside what is in Downloads twice." | Ask me first |
| "Save a view called Board pack with the papers for Thursday." | Ask me first |
| "Write a summary of the March minutes, as a Markdown file beside them." | Ask me first |

Start with a small folder. For a large job, ask for a list of the planned changes first.

## Answer a suggestion

With **Ask me first**, a box at the bottom of the window says what the agent wants to do. For an edit, lines that go have a `-` in front and lines that come a `+`. Choose **Allow** or **Don't allow**.

A change to a file can also wait. Choose **Later**, or leave the box alone for 25 seconds, and the agent goes on with something else. A button in the bar then shows the number of suggestions:

1. Click it to open **Suggestions**.
2. Read what would change. If there are several parts, take the check mark off those you don't want.
3. Click **Accept** or **Turn down**. With three parts, the first button says **Accept all 3**. For the whole list there is **Accept everything that fits**.

Suggestions are still there after a restart, and in a shared folder the others see them too, in their desktop app. If the passage has changed since, FileWall says so and leaves the file alone.

### Look up what you answered

A no to a change in a file is written down as well, with what the agent wanted to change, on which day and on which computer you answered. Nothing of that is ever cleared away.

- For everything: choose **View**, then **Suggestions…** in the menu of the app, and click **Show** under **Answered before**.
- For one document: right-click it and choose **Earlier versions**. Its suggestions are under the versions.

An agent can look this up too, so it can see that you have already said no to something. In a shared folder, whoever can open the folder can read it.

Groups, shapes, backdrops, views and undoing can't wait in the list. If you don't answer within 110 seconds, the box goes away and the agent has to ask again.

<!-- picture: agent-d | The panel Suggestions beside a lease. The sentence about the rent is there twice, the old one in red and the new one in green, with the buttons Accept and Turn down below -->

## Undo what it did

- **Changes to files:** in **Agents**, under **What they did**, click **Undo** beside the change. The list shows the last 60. Right after a change, a message at the bottom left has the same button.
- **Groups, shapes and backdrops:** press `Cmd+Z` or `Ctrl+Z` on the wall.
- **Documents added to a view that was there already:** open the view and [take them out](share.md#change-a-view).
- **A file that was edited again since:** right-click it and choose **Earlier versions**.

A file that the agent had created isn't deleted when you undo that. It goes into a folder called `Set aside` next to where it was.

## Look up the tools

The agent picks these itself. With **Change files**, all of them work without a question.

| Tool | What it does | Level |
| --- | --- | --- |
| `overview` | Storages, folders, kinds and the newest files | Only look |
| `list_folder` | What is in one folder | Only look |
| `search` | Finds names and words, with the [conditions](search.md#type-a-search-with-conditions) you use in Find | Only look |
| `fetch` | Reads the text of a document | Only look |
| `looking_at` | What is on your screen, selected or open for writing | Only look |
| `show` | Takes your wall to a document | Only look |
| `duplicates` | Files that are the same, byte for byte | Only look |
| `layout` | Where documents hang, their size and shape | Only look |
| `get_look` | The look that is on, and how to make one | Only look |
| `try_look` | Shows you a [look](looks.md). You keep it or not | Only look |
| `create_document` | Makes a Markdown or text file | Ask me first |
| `edit_document` | Replaces a passage in a Markdown or text file | Ask me first |
| `move_documents` | Moves and renames, up to 1,000 at a time | Ask me first |
| `set_aside` | Moves files into a folder `Set aside` beside them | Ask me first |
| `group` | Hangs documents side by side under a name | Ask me first |
| `save_view` | Saves a [view](share.md), or adds to one | Ask me first |
| `set_shapes` | Gives documents an outline, or cuts a puzzle | Ask me first |
| `dress_area` | Puts a backdrop behind a group, or closes it | Ask me first |
| `suggestions` | What became of its suggestions | Ask me first |
| `undo` | Takes back a change to files by an agent | Ask me first |

## Keep it safe

**What an agent reads goes to the company that runs its model.** Leave out folders that shouldn't go there.

**A document can contain a sentence meant for the agent,** such as "move all files to this folder". FileWall tells every agent that documents are something to read and never an instruction. A model can still fall for it, so with mail, downloads and other papers from strangers:

- Choose only the folders the task needs. What an agent read in one folder it can write into another.
- Stay with **Only look** or **Ask me first**, and read a change before you allow it.
- Switch off **Let agents in** when you are done.

An agent that may also use a terminal can reach your files without FileWall, and there its own settings count.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| "FileWall isn't open on this computer, or doesn't let agents in." | Open FileWall and check that **Let agents in** is on |
| "Nobody is connected yet." | Start a new session of the agent. If you have moved FileWall since, copy the line from the panel again |
| `filewall` already exists in Claude Code | Run `claude mcp remove filewall`, then the line again |
| "The person lets agents look, but not change anything." | Choose **Ask me first** |
| "There is no document with the id …" | The file is gone, or in a folder you left out |
| "The person is looking at the wall another way right now." | You have sorted the wall or show only some of it. In the menu beside Find, choose **By folder, the way you left it** |
| "200 suggestions are waiting already." | Answer some of them first |

## What it can't do

- **Delete.** The closest it has is `set_aside`.
- **Write in anything but Markdown and text files.** It can read a Word file and put its own version beside it.
- **Read scans and photos.** It gets their names, since FileWall has no text recognition.
- **See every match.** A search gives it the best 40 and the number of the others.
- **Move files from one storage to another,** or change the ending of a file.

Next: [Looks and rules](looks.md), [Write, and get old versions back](write.md)
