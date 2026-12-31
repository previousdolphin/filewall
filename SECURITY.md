# Security

Please report a problem in private: on this project's page, open **Security**, then **Report a vulnerability**. Don't open a public issue for it. Say what you did, what happened, and which version it was.

## What the app can reach

- On a computer it reads and writes only the folders you put on the wall.
- Pages you haven't opened are read by a separate process, and its parsers have limits on size and depth.
- There are no accounts, ads or usage statistics. The app talks to the storage and the cloud that you set up yourself.
- Agents are shut out until you turn them on. There are three levels: look, ask first, and change. An agent can't delete files, leave the folders on the wall or see hidden files, and every change it makes is written down. Changes to files can be undone.
- Your own cloud is protected by one long key. Anyone who has it can read and change that wall, so treat it like a password.

The downloads aren't signed by Apple or Microsoft yet. Compare the checksum on the release page before you open one.
