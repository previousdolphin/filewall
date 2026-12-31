# Changing FileWall

You're welcome to use it, take it apart and change it. If you want your change in here, open a pull request.

You need Node.js 24 for the tests. The app itself also builds with 22.18.

    npm install
    npm run desktop      # the app. Open a copy of a folder in it, not the original
    npm run check        # types
    npm test             # the quick tests, about a minute

Start with a copy of a folder. The app writes into real files.

## You may not need to change the code

- **A look** is one small file: colors, type and shapes. Open **Look** in the app, change it, and save it as a file.
- **A setup** adds rules to a look, such as "pictures become cards in a binder". The ones that come with the app are at the end of `shared/theme.ts`.
- **An outline** for a window is an SVG path. It's stored as one value of the document.

New setups are the easiest thing to contribute. Send the file, a picture of it, and a line about who it's for.

## What a change should keep

- The real file is the master. Never rewrite one that nobody edited, and keep the version before each save.
- Nothing may be deleted by an agent. It can only set things aside.
- A wall of 200,000 files has to stay smooth. Don't hand a list of files to a function as separate arguments, and don't walk through all of them on every frame.
- Say things in plain words.
- When you change what is read from files, raise `HOW` in `shared/skim.ts`. When you change what is drawn, raise `VERSION` in `src/pages/shelf.ts`.

`blood/` holds the parts written in [Blood](https://github.com/anomalyco/blood), as WebAssembly in `blood/built`. You only need Docker and `npm run blood` if you change those.

By sending a change you agree that it is under the same license as the rest, Apache 2.0.
