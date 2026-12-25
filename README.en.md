# Microsoft To Do import

[简体中文](README.md)

Sign in to Microsoft and bring your To Do into NextTodo in one go: lists become folders and tasks become tasks, with their dates, repeats, reminders, steps, notes and the days they were completed. It only reads To Do and never changes what is there.

## How to use

1. Once installed, a Microsoft To Do import page is added. Tap Sign in to Microsoft, sign in on the page that opens, agree to have your tasks read, and come back to NextTodo. Any personal account works; for one of a company or school, an administrator may have to approve it first.
2. First comes a preview: how many tasks will come in, to do and done; what can't come as it is, such as a repeat NextTodo doesn't have, is said with how many tasks, what becomes of them and their titles. Here you choose:
   - which lists to import, by default all but Flagged Emails;
   - the folder they go into, the top level by default;
   - whether completed tasks come too, as they do by default, and files, where they can be read;
   - whether steps become a checklist in the description, or tasks.
3. Tap Import. Once done there is Undo, which deletes the tasks this import made and the folders it made for them; the change log can undo that too. To try other options, undo and import again.

- For now Microsoft doesn't let the files of personal accounts be read: the preview lists the tasks that have some, for you to download from To Do and add yourself. Where they can be read (accounts of a company or school), files are downloaded after the tasks. If that breaks off, or you close the page, sign in again and tap Import files to go on.
- Importing again skips those imported before and still there, leaving changes made to them alone; those deleted come in again, and one moved to another list in To Do counts as new. They go where you chose last time unless you choose otherwise.
- On the web, signing in to Microsoft needs an address that starts with https://. If your own server has none, import in the app.
- Don't import on two devices at the same time: neither knows yet what the other has imported, and everything comes twice. If it did, undo one of the two.

### What becomes what

| In To Do | In NextTodo |
|---|---|
| Lists | Folders; what is in the default list, “Tasks”, goes right into the place chosen. A list with the name of a folder already there goes into that one; where that is a plugin's, into a new one with 2 after its name |
| Title, note | Title, description; without a title, the first line of the note. Of a note over 20,000 characters, steps in it as a checklist included, only the first of it |
| Steps | A checklist in the description, ticked as they were; with “As tasks”, prerequisites of the task they belong to: that comes up once they are done |
| Starred (important) | Starred |
| Due date | Due |
| Reminder | With a due date, at that time on the day or so many days before, moving along with it; without one, after it or more than 30 days ahead, once at its own time if that is still to come |
| Repeat | Every so many days, weeks on given days, months on a day or on the nth weekday, and years, all repeating from the due date. Those NextTodo doesn't have, such as the first workday of a month, only this time |
| Completed | Done. To Do keeps the day only: the time is there where the task wasn't changed after that day, otherwise it is noon |
| Categories | Tags, blanks and punctuation as `-`, those of digits alone with `_` before them, at most 10 a task |
| Files | Files, up to 20 MB each; not those of personal accounts |
| Links added by mail and other apps | Links in the description |

Microsoft doesn't give out My Day, groups of lists, who a list is shared with, the tasks in Assigned to me or an order of your own, so those can't come; tasks count as added when they are imported, the newest first.

## Permissions

- Read (`read`): reads folders and tasks, to find folders of the same names and skip those imported before that are still there.
- Write (`write`): adds folders and tasks; Undo deletes what the import made.
- Files (`attach`): adds the files in To Do to the tasks.
- Network (`network`): connects only to login.microsoftonline.com to sign in and graph.microsoft.com to read To Do, with read-only access (`Tasks.Read`). The sign-in lasts while this page is open, isn't kept, and doesn't pass through NextTodo's server.

Once you are done, you can take NextTodo's access back at [account.live.com/consent](https://account.live.com/consent/Manage) (for a company or school account, [myapps.microsoft.com](https://myapps.microsoft.com)).

This is an official [NextTodo](https://github.com/JunieXD/NextTodo) plugin, written from the [plugin template](https://github.com/JunieXD/nexttodo-plugin-template). NextTodo is not connected with Microsoft; Microsoft To Do is a product of Microsoft.
