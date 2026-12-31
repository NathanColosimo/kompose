import { expect, test } from "bun:test";
import { eventLinks, extractMeetingLink } from "./meeting";

test("a quoted Zoom href keeps the password without the HTML quotes", () => {
  const url = "https://us02web.zoom.us/j/123?pwd=Ab+C%2F=";
  for (const quote of ['"', "'"]) {
    const description = `<a href=${quote}${url}${quote}>Join</a>`;
    expect(extractMeetingLink({ description })).toEqual({ label: "Zoom", url });
  }
});

test("only the href decodes HTML query separators", () => {
  const url = "https://zoom.us/j/123?uname=Pat&amp;pwd=AbC";
  for (const description of [
    `<a href=' ${url}'>Join</a>`,
    `<a HREF = "${url}">Join</a>`,
  ]) {
    expect(extractMeetingLink({ description })?.url).toBe(
      "https://zoom.us/j/123?uname=Pat&pwd=AbC"
    );
  }
  expect(extractMeetingLink({ description: url })?.url).toBe(url);
});

test("mixed-case HTTP(S) links keep their spelling in every source", () => {
  const url = "HtTpS://Meet.Google.com/AbC";
  for (const event of [
    { conferenceData: { entryPoints: [{ uri: url }] } },
    { location: url },
    { description: `Join at ${url}` },
  ]) {
    expect(extractMeetingLink(event)).toEqual({ label: "Google Meet", url });
  }
});

test("provider priority beats source order and the first link wins ties", () => {
  const uri = "https://zoom.us/j/1";
  const conferenceData = { entryPoints: [{ uri }] };
  const location = "https://zoom.us/j/2";
  const description = "https://zoom.us/j/3";
  expect(
    extractMeetingLink({ conferenceData, location, description })?.url
  ).toBe(uri);
  expect(extractMeetingLink({ location, description })?.url).toBe(location);

  const meet = "HTTP://meet.google.com/first";
  expect(
    extractMeetingLink({
      conferenceData,
      location,
      description: `${description} ${meet} https://meet.google.com/second`,
    })?.url
  ).toBe(meet);
});

test("invalid hosts and non-HTTP entry points leave the first web link as fallback", () => {
  const url = "https://example.org/O'Brien?q='a,b'&page=2";
  expect(
    extractMeetingLink({
      conferenceData: {
        entryPoints: [{ uri: "tel:123" }, { uri: "httpx://zoom.us/j/1" }],
      },
      location: "https://[bad",
      description: `${url} https://another.example.org`,
    })
  ).toEqual({ label: "Meeting link", url });
});

test("on the web, a link in the notes is a meeting only on a known host", () => {
  const agenda = "https://docs.example.com/agenda";
  const zoom = "https://us02web.zoom.us/j/123?pwd=Ab&uname=Pat";
  const uri = "https://meet.google.com/abc-defg-hij";
  expect(
    eventLinks({
      description: `<a href="${zoom.replace("&", "&amp;")}">${zoom.replace("&", "&amp;")}</a> Find your local number: https://us02web.zoom.us/u/kd1 Agenda: ${agenda}`,
    })
  ).toEqual({ meetingLink: { label: "Zoom", url: zoom }, notesLink: agenda });
  expect(
    eventLinks({
      conferenceData: { entryPoints: [{ uri }] },
      description: `${uri}?authuser=0 ${agenda}`,
    })
  ).toEqual({
    meetingLink: { label: "Google Meet", url: uri },
    notesLink: agenda,
  });
  expect(eventLinks({ description: agenda })).toEqual({
    meetingLink: null,
    notesLink: agenda,
  });
  // As a place, it's where the event is.
  const room = "https://calls.example.com/room";
  expect(eventLinks({ description: room, location: room })).toEqual({
    meetingLink: { label: "Meeting link", url: room },
    notesLink: undefined,
  });
});
