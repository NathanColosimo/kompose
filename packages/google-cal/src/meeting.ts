import type { Event as GoogleEvent } from "./schema";

export interface MeetingLink {
  /** e.g. "Zoom", or "Meeting link" when no rule matches the host */
  label: string;
  url: string;
}

/** A URL on one of these hosts is a meeting link. */
interface MeetingRule {
  /** A host starting with "." matches its subdomains instead. */
  hosts: readonly string[];
  /** Shown on the join button. */
  label: string;
}

/** Earlier rules win when an event has several links. */
const MEETING_RULES: readonly MeetingRule[] = [
  { hosts: ["meet.google.com"], label: "Google Meet" },
  { hosts: ["zoom.us", "zoom.com", ".zoom.us"], label: "Zoom" },
  { hosts: ["teams.microsoft.com"], label: "Microsoft Teams" },
  { hosts: ["webex.com", ".webex.com"], label: "Webex" },
];
const OTHER_MEETING = MEETING_RULES.length;

/** The index of the rule matching this host, or `OTHER_MEETING`. */
function ruleIndex(hostname: string): number {
  const host = hostname.toLowerCase();
  const index = MEETING_RULES.findIndex((rule) =>
    rule.hosts.some((ruleHost) =>
      ruleHost.startsWith(".") ? host.endsWith(ruleHost) : host === ruleHost
    )
  );
  return index === -1 ? OTHER_MEETING : index;
}

// In HTML, the matching quote ends the href. A bare URL can contain
// apostrophes. It ends before the punctuation after it, but keeps the "(b)" of
// "…/a_(b)".
const URL_REGEX =
  /\bhref\s*=\s*(?<quote>["'])\s*(?<href>https?:\/\/[^\s<>]+?)\s*\k<quote>|https?:\/\/(?:\([^\s<>"()]*\)|[^\s<>"()])*(?:\([^\s<>"()]*\)|[^\s<>"().,;:!?'\]])/giu;
const HTML_AMPERSAND = /&(?:amp|#0*38|#x0*26);/giu;

/** The web addresses in a text, in its order. */
const linksIn = (text: string) =>
  Array.from(
    text.matchAll(URL_REGEX),
    // By number: on the phone (Hermes) `matchAll` gives no `groups`.
    (match) => match[2]?.replace(HTML_AMPERSAND, "&") ?? match[0]
  );

function* meetingUrls(event: Partial<GoogleEvent>) {
  for (const entry of event.conferenceData?.entryPoints ?? []) {
    if (entry?.uri) {
      yield entry.uri.trim();
    }
  }

  yield* linksIn(event.location ?? "");
  yield* linksIn(event.description ?? "");
}

export const extractMeetingLink = (event: Partial<GoogleEvent>) =>
  firstMeeting(meetingUrls(event));

/**
 * For the web, where a link in the notes has a button of its own: only one on
 * a known host is a meeting there.
 */
export function eventLinks(event: Partial<GoogleEvent>) {
  const { description, ...rest } = event;
  const inNotes = linksIn(description ?? "").filter((url) => URL.canParse(url));
  const isMeeting = (url: string) =>
    ruleIndex(new URL(url).hostname) !== OTHER_MEETING;
  const meetingLink = firstMeeting([
    ...meetingUrls(rest),
    ...inNotes.filter(isMeeting),
  ]);
  return {
    meetingLink,
    notesLink: inNotes.find(
      (url) => !isMeeting(url) && url !== meetingLink?.url
    ),
  };
}

function firstMeeting(urls: Iterable<string>): MeetingLink | null {
  let best: { rule: number; url: string } | null = null;
  for (const url of urls) {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      continue;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      continue;
    }

    const rule = ruleIndex(parsed.hostname);
    if (!best || rule < best.rule) {
      best = { rule, url };
    }
  }

  if (!best) {
    return null;
  }
  return {
    label: MEETING_RULES[best.rule]?.label ?? "Meeting link",
    url: best.url,
  };
}
