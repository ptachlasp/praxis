# Get started with Praxis

Six small steps, about five minutes. You need Praxis [installed and turned on](../README.md#install).

https://github.com/user-attachments/assets/53d7e102-1d9c-4145-808b-c424dd1b1875

## 1. Write your first task

In any note, type:

```text
- [ ] Book the campsite today 5pm
```

A small hint shows the date Praxis read. Press **Tab** to accept it.

![A task typed in a note, with a hint showing the date Praxis read](images/start-1.gif)

## 2. See it in the calendar and timeline

Click the **Praxis** icon in the left sidebar. Your task is in the calendar. Use the icons at the top to switch between **Day**, **Week** and **Month**.

Now switch to the **Timeline**, at the top right. It's there too, under *No project*.

![The same task in the calendar's day, week and month, then in the timeline](images/start-2.gif)

## 3. Make a project

A project is a note with two properties. Create a note called `Camping trip` and type `---` on its first line. Obsidian opens a box for properties. Add these two:

| Property | Value |
| --- | --- |
| `tags` | `project` |
| `short` | `Camping` |

The note's name is the project's name. The short name is what you'll type in tasks.

![A new note given the tag project and the short name Camping](images/start-3.gif)

## 4. Add your task to the project

Go back to your task. At the end of the line, type `+Ca` and press **Enter** to pick *Camping*:

```text
- [ ] Book the campsite 2027-01-04 17:00 +Camping
```

The task now sits under *Camping trip* in the timeline.

![Typing + at the end of the task and picking Camping, then the task under Camping trip in the timeline](images/start-4.gif)

## 5. Write your first query

A query is a list that keeps itself up to date. In your project note, type these lines (Obsidian adds the last one for you):

````text
```praxis
not done
project is Camping
```
````

Click the note's title to see the list.

![A two-line query typed in the project note, which becomes a list](images/start-5.gif)

## 6. Add a Quick Task

You don't have to be in the right note to add a task. Click the **+** icon in the left sidebar, and type:

```text
Buy a tent sat 11am +Camping
```

Press **Enter** to pick the project, then **Enter** again to add the task.

Look at your project note again: the new task is already in the list. Praxis saved it in that note too, under *Plan*. A task with no project goes in the daily note for its day.

![A Quick Task typed in its window, which then appears in the project's list](images/start-6.gif)

## Coming from the Tasks plugin?

You can move your tasks over in one go. Open **Settings → Praxis → Maintenance** and, next to **From Tasks**, press **Start…**. Praxis lists every change it would make, and nothing is written until you press **Make these changes**.

```text
- [ ] Pay the water bill ⏫ 📅 2027-01-08
```

becomes

```text
- [ ] Pay the water bill {2027-01-08} p1
```

Your `tasks` query blocks become `praxis` ones. The review lists any lines in them that Praxis can't read.

**To go back,** press **Start…** next to **Back to Tasks**, on the same page. Anything Tasks has no place for, such as a time or a project's short name, stays in the task as plain text.

Your notes are backed up both ways, and **Undo the last change** puts them back.

![Tasks moved from the Tasks format to Praxis, with every change listed first, then moved back](images/start-7.gif)

## That's it

You can now write tasks, see them, and group them into projects. When you want deadlines, repeats, reminders or more queries, see the [task and query guide](guide.md).
