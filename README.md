![Praxis banner: Your task and project manager in Markdown](docs/images/praxis-banner.png)

# Praxis

**See everything you’ve planned, without leaving your notes.**

Praxis is a task and project manager for Obsidian. Write tasks in plain words in any note, then see them on a calendar, a timeline, project cards and lists. Each task stays a line of text in your own notes.

New to Praxis? [Start here](docs/getting-started.md).

## Add tasks from anywhere

- **In any note.** Type `- [ ] Call the joiner tomorrow 2pm` on a new line and Praxis fills in the date.
- **With Quick Task.** Open it anywhere in Obsidian and type the same plain words. It shows you what it read before you save.
- **On the Calendar.** Drag across an empty slot.
- **On your phone.** Tap **+ Task** in Obsidian, or add a task straight from your Android home screen.

![Tasks typed in a note in plain words appear in the calendar below](docs/images/typing.gif)

![Dragging across an empty slot on the calendar opens Quick Task, which shows the project, time, priority and reminder it read](docs/images/quick-task.gif)

## Multiple views: Calendar, Timeline, Queries

### Calendar view

Day, week, month and agenda. Drag a task to move it, or pull its edge to make it longer.

![A task dragged to a new day and made longer in the week view, then the month and agenda](docs/images/calendar.gif)

You can also see events from Google Calendar, Apple Calendar and others beside your tasks. Praxis only reads them. See [how to add a calendar](docs/calendars.md).

### Timeline view

All your projects stacked on one page, where you can scroll days, weeks or months into the future. Spot the bottlenecks and move tasks to quieter periods.

![A task dragged along the project timeline, then the timeline by weeks and by months](docs/images/timeline.gif)

### Queries

Run a task query in any note:

````
```praxis
not done
happens before next week
```
````

Praxis queries support relative dates, such as `next week`. The list keeps itself up to date.

![A query typed in a note becomes a list of this week’s tasks by project](docs/images/query.gif)

## Project management

Notes with the YAML `tags: project` are recognised as projects and get their own card, colour, icon and deadline. Assign tasks to the project with its `+short` name, e.g. `- [ ] Call the joiner +Kitchen`.

Use the **Projects view** to display all your projects. Each project has its own card, with its progress and next tasks. Sort them, group them, or just drag them around in whatever arrangement you prefer.

![Project cards: a task ticked, a card dragged to a new place, the cards grouped by status, then the overview](docs/images/projects.gif)

## Other features

### Multi-step tasks

Number the steps under a task and they happen in order. Tick one and the next comes up, straight away or after a gap such as `1w after`.

![Ticking a step brings up the next one, and the note is updated too](docs/images/sequence.gif)

### Plan with an AI, keep your vault private

Copy a list of tasks as Markdown and paste it into a chat. The rest of your vault stays with you.

![The copy button on a query copies its tasks as Markdown, ready to paste into an AI chat](docs/images/copy-markdown.gif)

### Repeating tasks, snooze and reschedule

Add `every monday` to a task and it repeats. When plans change, edit a single instance, all that follow, or the whole series. Postpone a task by a day or to next week, and snooze a reminder until a better time.

![One day of a repeating task dragged to a new time, with a choice of this task only, this and following, or all](docs/images/repeats.gif)

### Optional notes under a task

Add `note: ...` at the end of your task for extra context.

## On your phone

Praxis works in Obsidian’s mobile app, with views made for a small screen. On Android there’s also Praxis Companion, which gives you:

- Reminders as notifications, even when Obsidian is closed.
- A “Quick Task” widget for adding tasks from your phone’s home screen.
- A “Query” widget that displays any task query you like.

The widget runs its queries on the phone, so it needs no computer. It lists what has synced to the phone. Get the app, and read how it works, at [Praxis Companion](https://github.com/ptachlasp/praxis-companion).

![Four Praxis Companion screens on Android: the query widget, your reminders, Quick Task and Snooze](docs/images/android-app.png)

## Easy to start, easy to leave

Coming from Tasks or Integrated Task Manager? Praxis converts your tasks, keeps a backup and lets you undo it. You can turn them back into the Tasks format whenever you like.

For every date word, task detail and query, see the [Praxis task and query guide](docs/guide.md).

## Install

1. In Obsidian, open Settings → Community plugins. If you haven't used community plugins before, turn them on there.
2. Press **Browse** and search for **Praxis**.
3. Press **Install**, then **Enable**.

Praxis needs Obsidian 1.13 or later, and works on computers, phones and tablets.

Then open Settings → Praxis → General and press **Add sample pages**. You get a sample project, a note with a few tasks and a page of queries, in a folder of their own. Nothing you already have is changed. Delete the folder when you've finished with it.

### Install it by hand

1. Download `praxis-0.9.5.zip` from the [latest release](https://github.com/ptachlasp/praxis/releases/latest).
2. Unzip it into your vault's `.obsidian/plugins` folder, so that you have `.obsidian/plugins/praxis/main.js`. The `.obsidian` folder is hidden on most computers.
3. Restart Obsidian, then turn Praxis on under Settings → Community plugins.

## Settings worth knowing

- **Where Quick Task puts tasks:** the project's note (the daily note if there's no project), always the daily note, or one note you choose.
- **Project tag:** the tag that makes a note a project (`project` unless you change it).
- **Project template**, and the folder for new projects. Both follow the file if you rename or move it.
- **Folders to leave out:** tasks and projects there don't show, and don't remind you.
- **Praxis folder:** where Praxis keeps its own files (the phone app's notes, icons and backups). It's called `Praxis` unless you rename or move it.
- **Your calendars:** events from Google, Apple and other calendars, shown beside your tasks.
- **Your region:** the day the week starts on, 12 or 24-hour times, and how `11/12` is read.

## Privacy and network use

Praxis sends nothing about you or your notes anywhere. It has no accounts, ads or tracking, and it works offline. It goes online for two things only, and only if you set them up:

- **Your calendars.** If you add a calendar in Settings → Praxis → Calendar, Praxis fetches it from the address you gave when Obsidian opens, about every 30 minutes while it's open, and when you run *Refresh calendars*. It never writes to your calendar. The address works like a password, so it's kept in Obsidian's secret storage on that device, not in your notes or in Praxis's settings. The last copy of the calendar is kept on the device too, outside your vault. Removing the calendar deletes both.
- **A project icon from the web.** If you paste the address of an image in the *Choose an icon* window and press Use, Praxis fetches it once and keeps a small copy in the Praxis folder.

As with opening any web page, those sites can see the request. For both:

- Praxis accepts only `https` addresses (a calendar's `webcal` address is opened as `https`), and refuses ones on your own computer or local network.
- Obsidian gives plugins no way to refuse a redirect or to stop a very large download early. So use addresses of sites you trust.

Praxis changes your notes when you add, edit or tick a task, change a project, or bring in tasks from the phone app. When you leave a task line you've just typed, it also writes the date out its own way (you can undo that, or switch it off). Clearing up old tasks and migrating show you every change first, and keep a backup.

## Support Praxis

Praxis is free. If it helps you, you can [buy me a coffee on Ko-fi](https://ko-fi.com/ptachlasp).

## Building it yourself

See [Developing Praxis](docs/developing.md).

## Licence

[MIT](LICENSE)

Praxis includes two libraries: [ical.js](https://github.com/kewisch/ical.js), which reads calendars, under the [Mozilla Public License 2.0](https://mozilla.org/MPL/2.0/), and [yaml](https://github.com/eemeli/yaml), under the ISC licence. Both are used unchanged. Their notices are at the top of `main.js`.

![Praxis logo](docs/images/praxis-logo.png)
