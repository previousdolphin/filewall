# Folders, clouds and servers

Several folders, cloud drives, buckets and servers can hang on one wall. The files stay where they are.

## Add a second folder

Every place your files are in, such as a folder, a cloud drive, a bucket or a server, is called a storage. A wall can hold several.

1. Click the name of the wall at the top left and choose **Storage on this wall**.
2. Click **Add storage**. The list shows the cloud drives, folders and connected drives on your computer.
3. Click one of them. For any other folder or network drive, choose **Another folder**, pick it and click **Add**.

The new storage gets an area of its own on the wall, and Find searches it too. You can hang windows from two storages side by side, and each file stays in its storage. To move a file from one to another, use the Finder or Explorer.

A folder inside one that is on the wall is there already, so it can't be added again. Nor can a folder around it, until you take the smaller one off. On the first screen you can tick several places and put them on one wall together.

## Add Google Drive, SharePoint, OneDrive or Dropbox

FileWall doesn't sign in to these services. It reads the folder that their own app keeps on your computer.

1. Install the app of the service and sign in there. For SharePoint, sync the library with the OneDrive app.
2. In FileWall, click **Add storage** and pick the drive in the list. If a SharePoint library isn't there, pick its folder with **Another folder**.

- **Files that are only in the cloud** are found by name. Click one and it is downloaded. To find the words in a whole folder, tell the service's app to keep that folder on your computer.
- **Google Docs** are only links in the folder. To have their pages on the wall, download them from Google Drive in the browser and add the downloaded folder. Google turns them into Word, Excel and PowerPoint files.
- **Shortcuts in Google Drive** aren't followed. Add the folder they point to as a storage of its own.

## Use a cloud drive without its app

[rclone](https://rclone.org) can sign in to some seventy services, among them all of the above. The desktop app shows whatever you have set up there. On Linux, Google Drive and OneDrive have no app of their own, so this is the way to them.

Install rclone, set up your drive and give it a short name, here `office`. The second line checks that it works, by listing the folders at the top.

```sh
rclone config
rclone lsd office:
```

In FileWall, click **Add storage** and pick `office`. Below the name it says, for example, "Google Drive, through rclone".

If it isn't in the list, look at the name. It can have the letters a to z, digits, spaces and `. _ + @ -`, and can't begin with a hyphen. Settings that rclone locks with a password can't be read. If rclone is in an unusual place, set the environment variable `WALL_RCLONE` to its full path before you start FileWall.

## Add a bucket

1. Click **Add storage**, then **A bucket**.
2. Choose the **Service** and fill in the form.
3. Click **Connect**. FileWall tries the key and says what is wrong if it doesn't work.

| Service | It asks for | Example |
| --- | --- | --- |
| Cloudflare R2 | **Account ID or address** | The ID, 32 characters |
| Amazon S3 | **Region** | `us-east-1` |
| Backblaze B2 | **Endpoint** | `s3.us-west-004.backblazeb2.com` |
| MinIO and others | **Address** | `https://minio.example.com` |
| Google Cloud Storage | **Address** | `https://storage.googleapis.com` |

For the last two, choose **Something else that speaks S3**. Its field for the region can stay empty. Google needs an HMAC key.

Under **Bucket, or bucket and folder**, `documents` takes the whole bucket and `documents/Contracts` one folder of it. **Access key ID** and **Secret access key** come from the service. To write, rename and delete here, the key has to be allowed to list, read, write and delete. For looking and searching, list and read are enough. On Amazon, this policy allows all four:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Effect": "Allow", "Action": "s3:ListBucket", "Resource": "arn:aws:s3:::documents" },
    { "Effect": "Allow", "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"], "Resource": "arn:aws:s3:::documents/*" }
  ]
}
```

## Add Nextcloud or another WebDAV server

1. In Nextcloud, make an app password under Settings, Security.
2. In FileWall, click **Add storage**, then **A server**.
3. Fill in **Address**, **User name** and **Password**, and click **Connect**.

| To add | Address |
| --- | --- |
| All your files in Nextcloud | `cloud.example.com` |
| One folder in Nextcloud | `https://cloud.example.com/remote.php/dav/files/anna/Contracts` |
| Another server | The WebDAV address from its settings |

For servers and buckets, an address with `http` works only if the computer is nearby: `localhost`, a name that ends in `.local`, or a number such as `192.168.1.20`.

FileWall looks for changes on buckets and servers about once a minute, less often if they are very large. Through rclone it can take a few minutes.

## Know where the keys are kept

| You connected it in | The key is |
| --- | --- |
| The desktop app | In FileWall's settings, locked with your computer's keychain |
| The desktop app, on a Linux system without a keychain | In memory, until you quit. Then you connect it again |
| The web app | In your own cloud, locked. The browser doesn't keep it |
| rclone | In rclone's own settings |

## Know which copy counts

There is no import. What hangs on the wall is the file in its storage, and that storage decides who may open it. FileWall has no accounts, and your files never pass through a server of the project.

A second copy exists only if you turn on [your own cloud](server.md). It takes in every storage on the wall, not single folders. Then this applies:

| What happens | What FileWall does |
| --- | --- |
| You change a file in one place | Changes it in the other too, and keeps the version before |
| A file changed in both places | Keeps [both versions](write.md#sort-out-a-file-that-changed-in-two-places), side by side |
| You delete a file on a computer | Deletes only that computer's copy. The cloud and your other computers keep theirs |
| You delete a file in the web app | Deletes only the cloud's copy. Your computers keep theirs, and don't send it up again by themselves. For that they need version 0.3.1 |
| You delete the last copy | Stops first. It says that the file is nowhere else, and deletes it only after a second click |
| More than 20 files, or a whole folder on a disk or server, are suddenly gone | Keeps their windows until you click **Take them off** |

To know what the last copy is, your cloud notes for each computer which files it has. A computer that hasn't been in touch for 30 days doesn't count, and neither does one on which you stopped syncing, if the cloud could be told. The app says so if it couldn't. A computer that still has version 0.3.0 isn't counted either. If the cloud can't be reached, FileWall says that it can't be sure.

### See what is in only one place

Click **Synced** in the bar to open **Cloud**. Two lists appear there when there is something to show:

- **Not on this computer:** what you deleted here. The cloud still has it. **Bring back** gets the file as it is in the cloud now, under the name and in the folder it has there. **Delete in the cloud too** deletes the other copy as well.
- **Not in the cloud:** what was deleted in the web app. This computer still has it. **Copy to the cloud** sends it up again.

If you put a file back from the trash yourself, under the same name in the same folder, it is the same document again, unless it was renamed or deleted elsewhere in the meantime. Then it is a new one, and goes to your cloud and your other computers.

## Take a storage off the wall

1. Click the name of the wall and choose **Storage on this wall**.
2. Under the storage, click **Take off**, then **Take it off this wall**.

The files stay where they are, and so does a copy in your own cloud. If some of them are only in the cloud, FileWall says how many before you confirm. If you add the storage again later, its documents hang the way you left them. The words FileWall has read stay on your computer too, in its [settings folder](install.md#find-the-settings-and-the-cache).

## If something goes wrong

**Storage on this wall** says how each storage is doing. The last two messages come when you connect one.

| It says | What it means |
| --- | --- |
| "Can't be reached right now" | A drive is unplugged or a server doesn't answer. The windows stay, and it comes back by itself |
| "the Mac keeps it closed to this app" | Allow it in System Settings, under Privacy & Security, Files and Folders |
| "its key isn't saved on this computer any more" | Add the storage again with its key. Everything is where it was |
| "One folder isn't open to you" | The storage doesn't let you in there |
| "You can look at this storage but not add anything to it" | You may only read, see [Share a view](share.md#work-in-a-folder-you-may-only-read) |
| "there are more than fit on a wall" | It has more than 250,000 files, and the rest is left out. Take it off and add the folders in it that matter |
| "there is no WebDAV at that address" | Copy the full address from the settings of the server |
| "the region is wrong for this bucket" | Look up the region of the bucket at the service |

- In the web app, a folder on the computer opens only in Chrome or Edge.
- The way through rclone was tested with a folder in place of a cloud, not with real accounts.

Next: [Share a view](share.md), [Your wall on a phone](server.md)
