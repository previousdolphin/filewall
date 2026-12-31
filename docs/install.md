# Install FileWall

On a Mac or on Linux one line does it, and for Windows there is a zip. Updating and removing are further down.

## Install on a Mac or on Linux with one line

Paste this into a terminal:

```sh
curl -fsSL https://filewall.placeright.now/install.sh | sh
```

It needs macOS 13 or newer, or Linux on an x86-64 computer. It doesn't ask for an administrator password. You can [read the script](https://filewall.placeright.now/install.sh) first. This is what it does:

1. It picks the package for your computer and downloads it from the release page on GitHub.
2. It downloads the published checksums and compares. If the package differs by one byte, nothing is installed.
3. It puts the app in place. An older FileWall that is there already gets replaced.

| System | Where the app goes | How to start it |
| --- | --- | --- |
| Mac | `/Applications`, or `Applications` in your home folder if you may not write to the first | Open FileWall like any other app |
| Linux | `~/.local/share/FileWall` | `~/.local/bin/filewall` |

To put it somewhere else, name a folder:

```sh
mkdir -p "$HOME/Apps"
curl -fsSL https://filewall.placeright.now/install.sh | FILEWALL_TO="$HOME/Apps" sh
```

## Download it by hand

On Windows this is the way to install it. All packages are on the [release page](https://github.com/previousdolphin/filewall/releases/latest).

| Computer | File | Size |
| --- | --- | --- |
| Mac, Apple silicon | `FileWall-0.3.1-mac-apple-silicon.zip` | 134 MB |
| Mac, Intel | `FileWall-0.3.1-mac-intel.zip` | 140 MB |
| Windows 10 or newer, 64-bit | `FileWall-0.3.1-windows.zip` | 173 MB |
| Linux, x86-64 | `FileWall-0.3.1-linux.tar.gz` | 138 MB |

To see which Mac you have, open the Apple menu and choose **About This Mac**. It names either an Apple chip or an Intel processor.

1. Download the file and unpack it.
2. On a Mac, drag `FileWall.app` into Applications. On Windows and Linux you get a folder called `FileWall`. Put it where it can stay, and keep everything in it together.
3. Open `FileWall.app`, `FileWall.exe` or, on Linux, the program `FileWall` in that folder.

To check a download, compare its checksum with the line for that file in `SHA256SUMS.txt` on the release page. In a terminal on a Mac:

```sh
shasum -a 256 ~/Downloads/FileWall-0.3.1-mac-apple-silicon.zip
```

On Linux the command is `sha256sum`. In PowerShell on Windows:

```powershell
Get-FileHash "$HOME\Downloads\FileWall-0.3.1-windows.zip"
```

PowerShell prints capital letters and the list has small ones. That makes no difference.

## Open it the first time

FileWall isn't signed by Apple or Microsoft, so an app you downloaded by hand has to be allowed once. An app from the install line opens without this.

On a Mac:

1. Open FileWall. macOS says that it can't check the app. Close the message, and don't move the app to the trash.
2. Open **System Settings**, then **Privacy & Security**, and scroll down to the line about FileWall.
3. Click **Open Anyway** and confirm.

On Windows:

1. Open `FileWall.exe`. A blue window says that Windows protected your PC.
2. Click **More info**, then **Run anyway**.

## Update to a new version

FileWall doesn't look for updates. New versions are on the [release page](https://github.com/previousdolphin/filewall/releases).

1. Close FileWall.
2. Run the install line again. If you installed by hand, download the new package and put it in the place of the old one.

Your walls and settings stay, because they aren't stored in the app.

## Build it from the source

You need Git and [Node.js](https://nodejs.org) 22.18 or newer.

```sh
git clone https://github.com/previousdolphin/filewall
cd filewall
npm install
npm run desktop
```

The last line builds the app and opens it. The first time, it also downloads Electron, the window the app runs in.

To get an app you can keep, run:

```sh
npm run app
```

It makes the app for the computer you are on, in the folder `app`, and prints where it is.

## Find the settings and the cache

Everything FileWall remembers on this computer is in one folder:

| System | Folder |
| --- | --- |
| Mac | `~/Library/Application Support/FileWall` |
| Windows | `%APPDATA%\FileWall` |
| Linux | `~/.config/FileWall` |

To open it on a Mac, choose **Go**, then **Go to Folder** in the Finder and paste the line. On Windows, paste it into the address bar of Explorer. If you had FileWall before version 0.2.0, the folder may still be called `Wall`.

The folder holds your list of walls, the locked keys of buckets and servers, the search index and the pages that were already drawn. The index contains the words of your documents, also after you have taken a folder off the wall, so keep this folder as private as they are.

## Remove it

1. Close FileWall.
2. Delete the app. On Linux that is `rm -r ~/.local/share/FileWall ~/.local/bin/filewall`.
3. Delete the settings folder from the table above. Your saved keys go with it, and so does the arrangement of folders that you may only read.
4. If you connected Claude Code, run `claude mcp remove filewall`. For other agents, take `filewall` out of their MCP settings.

Your documents stay as they are. Beside them there are still FileWall's [hidden folders](start.md#see-what-filewall-leaves-in-your-folder), called `.wall`, with your earlier versions and, on drives without a trash, the files you deleted. In a shared folder they belong to the others too, so leave them there.

To list them in a folder of your own, here Documents:

```sh
find ~/Documents -type d -name .wall -prune
```

Once you have what you need from them, this deletes them for good:

```sh
find ~/Documents -type d -name .wall -prune -exec rm -r {} +
```

In PowerShell on Windows, the first line lists them and the second deletes them:

```powershell
Get-ChildItem "$HOME\Documents" -Recurse -Directory -Force -Filter .wall
(Get-ChildItem "$HOME\Documents" -Recurse -Directory -Force -Filter .wall) | Remove-Item -Recurse -Force
```

Files such as `Board pack.wall` are views that somebody saved. These commands leave them alone.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| "There is no ready-made FileWall for this computer yet." | You have Linux on an ARM processor, for example. Build it from the source |
| "The download isn't the file that was released" | Nothing was installed. Run the line again |
| "FileWall is open. Close it, then run this again." | Quit FileWall, on a Mac with `Cmd+Q`, and run the line again |
| "FileWall needs macOS 13 or newer." | There is no version for older systems |
| `filewall: command not found` on Linux | `~/.local/bin` isn't in your `PATH`. Start it with the full path, `~/.local/bin/filewall` |

The checksum finds a damaged download. It wouldn't find a release that somebody tampered with, because both come from the same place. To be sure of that, build the app from the source.

The Windows and Linux versions are built and their parts are tested, but nobody has worked with them for a day yet.

Next: [Your first wall](start.md), [Folders, clouds and servers](storages.md)
