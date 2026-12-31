# Where versions are named

Made by `node scripts/versions.mjs record`. Don't change it by hand.

`package.json` decides which version this is. `node scripts/versions.mjs set 0.4.0` changes it there and in every place in the first list. The tests, the web site and a release all stop if one place is out of step, or if a version is named somewhere that isn't listed here.

## The version of today

| Place | What it is |
| --- | --- |
| `package.json` | **Decides it** |
| `package-lock.json` | The package itself, twice |
| `CHANGELOG.md` | The first heading. A release takes its text from there |
| `docs/install.md` | The names of the downloads, six times |
| `scripts/install.sh` | The version that the one-line install gets. A copy of the one on the site |
| The app, its files and the names of the downloads | Taken from `package.json` when they are built |
| Releases on GitHub, and filewall.placeright.now | Compared by `node scripts/versions.mjs live` |

## What we build on

| What | Decided in | Named again in |
| --- | --- | --- |
| Node.js, at least | `package.json` | `README.md`, `docs/install.md`, `docs/server.md`, `CONTRIBUTING.md` |
| Node.js, for the tests and the server | `Dockerfile` | `.github/workflows/check.yml`, `CONTRIBUTING.md` |
| Blood | `blood/workspace.blood` | `blood/Dockerfile`, `blood/package.lock` |
| Electron | `package.json` | nowhere else |
| Vite | `package.json` | nowhere else |
| React | `package.json` | nowhere else |
| TypeScript | `package.json` | nowhere else |

The packages have their exact versions in `package-lock.json` and `blood/package.lock`, and `LICENSES.md` lists them.

## About older versions

These sentences say what used to be so. They keep their number.

| Place | Versions |
| --- | --- |
| `LIMITS.md` | 0.3.1 |
| `cloud/api.ts` | 0.3.0, 0.3.1, 0.3 |
| `cloud/room.ts` | 0.3.0, 0.3.1 |
| `desktop/main.ts` | 0.1, 0.2.0 |
| `desktop/sync.ts` | 0.2.1, 0.3.0, 0.3.1 (2 times) |
| `docs/install.md` | 0.2.0 |
| `docs/server.md` | 0.3.1 (2 times) |
| `docs/storages.md` | 0.3.0, 0.3.1 |
| `scripts/cloud.mjs` | 0.3 |
| `shared/place.ts` | 0.1, 0.2.1, 0.3 (2 times), 0.3.0 (2 times) |
| `test/copies.test.ts` | 0.3.0 |
| `test/index.test.ts` | 0.2.1 |
| `test/place.test.ts` | 0.1 |
| `test/safety.test.ts` | 0.2.1 |
