# Meeting Links

`packages/google-cal/src/meeting.ts` finds meeting links for the web and the
iPhone app, and `packages/state/src/meeting.ts` creates a Meet link.

## Finding a link

`extractMeetingLink(event)` looks at `event.conferenceData.entryPoints`
first, then at URLs in `event.location`, then in `event.description`.

- Hosts come from the `MEETING_RULES` table. A host starting with `.` also
  matches its subdomains. A new provider is one more rule.
- Rule order is the priority (Google Meet, Zoom, Microsoft Teams, Webex).
  Any other URL is an unrecognized "Meeting link" and comes last.

## Creating a Google Meet link

`buildGoogleMeetConferenceData()` returns a `conferenceData.createRequest`
with a `uuidv7` request ID. Google creates the meeting when the event is
saved, so adding one saves the event.

When an event carries `conferenceData`, the Google Calendar client sets
`conferenceDataVersion=1` on create and update. Without it Google ignores
the request.

## On the desktop

The Electron window's navigation handlers (`apps/electron/src/main.ts`) open
any link to another origin in the system browser (`shell.openExternal`), so a
meeting link never loads inside the app window.
