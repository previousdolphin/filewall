# Security

Please report a problem in private: on this project's page, open **Security**, then **Report a vulnerability**. Don't open a public issue for it. Say what you did, what happened, and which version it was.

## What the app can reach

- On a computer it reads and writes documents only in the folders you put on the wall. To offer you some, it looks which cloud folders, drives and rclone storages there are. What it remembers lies in its own data folder, and it changes the settings of the Claude app only when you ask it to.
- Files are read for Find on threads of their own inside the app, with limits on size, depth, memory and time. That keeps a broken file from stopping the wall, but it isn't a sandbox. The window that draws the pages runs in Electron's sandbox and can't load anything from the web.
- There are no accounts, ads or usage statistics. The app talks to the storage and the cloud that you set up yourself. On Windows and Linux it also gets a spelling dictionary from Google the first time.
- What FileWall writes about a document lies in the same folder as the document. A shared view gives nobody access and leaves out the names of documents, unless its maker wrote them in. Its note, its rule and the names of its groups, which are often names of folders, can be read by whoever can open the view. [LIMITS.md](LIMITS.md#sharing-who-can-see-what) says who can see what.
- Agents are shut out until you turn them on. There are three levels: look, ask first, and change. An agent can't delete files, leave the folders on the wall or see hidden files, and every change it makes is written down. A change to a file can be undone there, unless the file has been changed or moved since.
- Your own cloud is protected by one long key. Anyone who has it can read, change and delete everything in that cloud, and in the buckets and servers connected to it, so treat it like a password. What lies there isn't encrypted by FileWall.

The downloads aren't signed by Apple or Microsoft yet. Compare them with `SHA256SUMS.txt` on the release page; the install line does it for you. That finds a damaged download, but not a release that was tampered with. To be sure of that, build the app from the source.
