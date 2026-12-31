# Your wall on a phone

Your wall can also open in a browser, on your phone and on any other computer. For that it needs a server, and the server belongs to you.

## Choose where it runs

Wherever it runs, FileWall calls this server your own cloud.

| Where | You need | From outside |
| --- | --- | --- |
| [A computer at home](#run-it-at-home-with-docker) | Docker, or [Node.js](#run-it-without-docker) 22.18 or newer | Once you add [https](#give-it-an-address-with-https) |
| [A rented server](#give-it-an-address-with-https) | Docker, and a domain that points to it | Yes |
| [A host for containers](#use-a-host-for-containers) | An account with, for example, Fly.io, Railway or Render | Yes |
| [Cloudflare](#put-it-on-cloudflare) | An account there, and Node.js on your computer | Yes |

On Cloudflare, small walls fit into what is free. Its file storage, R2, includes 10 GB a month, but asks for a payment method.

There is no finished image to download, so every way starts with the source:

```sh
git clone https://github.com/previousdolphin/filewall
cd filewall
```

## Run it at home with Docker

```sh
docker compose up -d --build
docker compose logs filewall
```

The second line shows the key. Copy it into your password manager, open http://localhost:8080 and enter it. Only this computer can reach that address.

## Give it an address with https

Your phone needs an address with `https`. Without it, neither a browser nor the desktop app lets you sign in, except at `localhost`.

**On a rented server, or at home with a domain of your own.** The domain has to point to the computer, and ports 80 and 443 have to be open. Write the domain into a file called `.env` in this folder:

```sh
DOMAIN=wall.example.com
```

Then start it. The certificate comes by itself.

```sh
docker compose --profile https up -d --build
docker compose logs filewall
```

**With a tunnel or a reverse proxy,** let it lead to `localhost:8080`. It has to pass on the `Host` name and WebSockets, and allow uploads of 100 MB. In Caddy that is one line:

```sh
caddy reverse-proxy --from wall.example.com --to localhost:8080
```

## Use a host for containers

1. Let the host build the `Dockerfile`.
2. Open port 8080. If the host sets `PORT` itself, FileWall uses that.
3. Give it a disk at `/data` that stays when the container is replaced.
4. Run one machine, not several.
5. Look for the key in the log of the first start.

## Put it on Cloudflare

```sh
npm install
npm run cloud
```

1. A browser window opens. Sign in to Cloudflare there.
2. If R2 isn't switched on yet, the script stops and says where to do that. Then run it again.
3. At the end it prints the address and the key.

To choose the key yourself, write at least 20 characters into a file called `.wall-key` in this folder first.

## Run it without Docker

```sh
npm install
npm run serve
```

It prints the key and answers at http://localhost:5180, only on this computer. Everything is kept in `filewall-data` in the same folder. `Ctrl+C` stops it.

For another machine that has Node.js, build it here and copy the folder `dist-server` there:

```sh
npm run serve -- --build
```

Then, in the copied folder:

```sh
HOST=127.0.0.1 PORT=8080 WALL_DATA=/srv/filewall node --no-warnings server.mjs
```

In PowerShell, set each of the three on a line of its own first, for example `$env:PORT=8080`.

## Connect the desktop app

1. Click the name of the wall and choose **Cloud**.
2. Enter **Address of your cloud** and **Key**, and click **Start syncing**.
3. Wait until it says "Everything is in the cloud."

This copies every storage on the wall, and each becomes a wall of its own in the web app. If you add a storage later, choose **Stop syncing this wall**, which deletes nothing, and start again. From then on the files are in two places, and [each copy is deleted by itself](storages.md#know-which-copy-counts).

To get a wall onto another computer, choose **Bring one down from the cloud** on the first screen there, and pick an empty folder. If a wall is open there, that screen comes back once you [take its storages off](storages.md#take-a-storage-off-the-wall).

## Open it on your phone

1. Open the address in the browser.
2. Enter the key and tap **Open the wall**. The phone stays signed in for 90 days.
3. If there are several walls, pick one.

What you write there arrives in the files on your computer while FileWall is open there. For the gestures, tap the name of the wall, then **How it works**.

On a computer that isn't yours, choose **Sign out** under the name of the wall when you are done. Then delete the data of the site in the browser, because pages of your documents are still in it.

The web app can also open buckets and WebDAV servers where they are. Choose **All walls** under the name of the wall, then **A bucket** or **A server**.

## Look up the key, or change it

Whoever has the key can read, change and delete everything in this cloud, and in the buckets and servers you connected there. What they delete stays on your computers, if those have version 0.3.1 or newer. What they change reaches them, with the version before kept. The log shows it only the first time. If you lose a phone, change it.

| Where | To look it up | To change it |
| --- | --- | --- |
| Docker | `docker compose exec filewall cat /data/key` | The three lines below |
| Without Docker | Open `filewall-data/key` | Delete that file and start again |
| Cloudflare | Open `.wall-key` | `npm run cloud -- --new-key` |
| You set `WALL_KEY` | Look where you set it | Change it there. With Docker, run `docker compose up -d` |

With Docker, the last key in the log is the new one:

```sh
docker compose exec filewall rm -f /data/key
docker compose restart filewall
docker compose logs filewall
```

Leave the file `lock-key` alone, because it locks the passwords of connected storages.

Every device then needs the new key. In the desktop app, choose **Cloud**, then **Stop syncing this wall**, and start again with it.

## Back up and restore

With Docker, this makes a backup. Use a new folder name each time.

```sh
docker compose stop filewall
docker compose cp filewall:/data ../filewall-backup
docker compose start filewall
```

This puts it back, in place of what is there now:

```sh
docker compose stop filewall
docker compose run --rm --entrypoint sh filewall -c 'rm -f /data/walls/*.db*'
docker compose cp ../filewall-backup/. filewall:/data
docker compose run --rm filewall --restored
```

The second line removes the databases that the backup replaces. After a crash, a leftover journal beside them would otherwise get mixed into the backup.

When it says that it is running, press `Ctrl+C` and run `docker compose start filewall`.

Without Docker, stop the server and copy the folder `filewall-data`. To restore, put the copy in place of the whole folder and start once with `npm run serve -- --restored`.

The backup contains your documents and both keys, so keep it safe. For Cloudflare there is no backup command. Keep copies of `.wall-key` and `.lock-key`.

## Update

Bring the cloud up to date first, then the app on each computer. Until a computer has version 0.3.1, the cloud doesn't count its copies, and what you delete on it stays in the cloud.

Get the new source, then repeat the lines you started with. With Docker:

```sh
git pull
docker compose up -d --build
```

On Cloudflare, or without Docker, run `npm install` before `npm run cloud` or `npm run serve`.

## Look up a setting

These are environment variables. With Docker, `DOMAIN` goes into `.env`. The two keys and `WALL_CLEARING` go into the `environment` line in `compose.yaml`, once you remove the `#` in front. Leave the others alone there. On Cloudflare none of them apply.

| Name | What it sets | If you leave it out |
| --- | --- | --- |
| `PORT` | The port | 5180, with Docker 8080 |
| `HOST` | The network address it answers at | Only this computer. If `PORT` is set, every address |
| `WALL_DATA` | The folder for everything | `filewall-data`, with Docker `/data` |
| `WALL_KEY` | The key, at least 20 characters | It makes one |
| `LOCK_KEY` | What locks the passwords of connected storages | It makes one |
| `WALL_CLEARING` | `yes` deletes contents that nothing uses after a day, and those of deleted documents after about a month | It keeps them |
| `WALL_USER` | The user it goes on as when root starts it | With Docker `node` |
| `WALL_APP` | The folder with the built web app | `client` beside `server.mjs` |
| `DOMAIN` | The address, with `--profile https` only | `localhost` |

## What it doesn't do

- There is one key and no accounts. To show somebody a part of your documents, [share a view](share.md).
- It doesn't encrypt your documents. Whoever runs the server or the account can read them.
- Files over 95 MB aren't copied. Files that are only in iCloud, Dropbox or a similar service are copied once you open them on the computer.
- `docker compose down -v` deletes the volume with everything in it.
- It was tested in a container and with Node.js on a Mac, not at each of the hosts named here. `WALL_CLEARING` has only been used in tests, so have a backup first.

Next: [Folders, clouds and servers](storages.md), [Share a view](share.md)
