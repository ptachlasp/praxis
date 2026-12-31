# See your other calendars in Praxis

Praxis can show events from Google Calendar, Apple Calendar and other calendars beside your tasks. It only reads them: you can't change an event in Praxis, and Praxis never writes to your calendar.

## Add a calendar

1. Copy your calendar's iCal address. The steps for each service are below.
2. In Obsidian, open Settings → Praxis → Calendar and press **Add calendar**.
3. Paste the address and press **Add calendar**. You can give it a name and a colour of your own.

Do this once on each computer, phone or tablet. The names and colours sync with your settings, but the address doesn't. It works like a password, so Praxis keeps it on that device only.

### Google Calendar

1. On a computer, open [Google Calendar](https://calendar.google.com), then Settings.
2. On the left, under *Settings for my calendars*, choose the calendar.
3. Under *Integrate calendar*, copy **Secret address in iCal format**.

Some work and school accounts don't allow this, and then the address isn't there. If someone else gets the address, you can press *Reset* next to it in Google Calendar and paste the new one in Praxis.

### Apple Calendar (iCloud)

1. Open [iCloud.com/calendar](https://www.icloud.com/calendar) and sign in.
2. Next to the calendar's name, choose *Calendar Information*.
3. Turn on **Public Calendar** and copy the link.

This makes the calendar public: anyone who has the link can see it.

### Other calendars

Look in the calendar's settings for a way to share or publish it, and choose the iCal or `.ics` address, not the web page.

## What you'll see

- Events are in Day, Week, Month and Agenda, with a coloured outline and a dot. Tasks have a tick box; events don't.
- Click an event to see when and where it is, and its notes.
- To hide a calendar for a while, press the filter button and click its name. Task filters don't change which events show.
- Events don't show in the timeline or in query blocks, and Praxis doesn't remind you of them.

## When events are updated

Praxis reads your calendars when Obsidian opens, about every 30 minutes while it's open, and when you run the command *Praxis: Refresh calendars*. Google and Apple update these addresses in their own time, so a change may take a while to appear. With no connection, you see the last copy.

If something's wrong, Settings → Praxis → Calendar says what, under the calendar's name.

To see what Praxis keeps and where, read [Privacy and network use](../README.md#privacy-and-network-use).
