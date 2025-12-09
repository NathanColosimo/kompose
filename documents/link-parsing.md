# Link Parsing

The server reads metadata for the URLs attached to a task
(`tasks.parseLink`, one URL a call), and the clients fill task fields from
it. The service is `packages/api/src/services/link-parser/`; `LinkMeta` is a
Zod discriminated union on `provider` (`packages/db/src/schema/link.ts`),
stored as a JSONB array in `task.links`.

## How it works

1. `LinkParserService` asks each resolver in turn (`linkResolvers` in `service.ts`) and uses the first whose `matches(url)` is true, or the Open Graph fallback when none does.
2. A resolver fetches through `fetchJson(request, schema)` and `fetchText(request)` in `fetch.ts`, which turn a failed request, a non-2xx status, unreadable JSON, or a schema mismatch into a `LinkParseError`.
3. The client fills task fields from the **first** link's metadata only: the title if it is empty, and the duration if none was set.
4. Links alone are enough to save a task: the title comes from the first link.

## Provider detection

Each provider file in `providers/` exports a `LinkResolver`: `matches(url)` says which URLs it handles, and `resolve(url)` fetches their metadata. So a provider's URL patterns sit beside the code that reads them. They're tried in this order:

| Resolver | `matches(url)` |
|----------|----------------|
| `spotify` | `open.spotify.com/(track\|episode\|show\|album)/<id>` |
| `youtube` | `youtube.com/watch?v=<id>`, `youtu.be/<id>`, `youtube.com/shorts/<id>` (11-character ID) |
| `substack` | `*.substack.com`; `substack.com/inbox/post/` or `/home/post/p-`; a hostname in `SUBSTACK_CUSTOM_DOMAINS`; any URL with a `post_id` param |
| (none) | Open Graph fallback, `provider: "unknown"` |

A YouTube URL without a valid video ID falls through to Open Graph rather than failing.

These are not plugins (see [`plugins.md`](./plugins.md)): a user links nothing, and they use Kompose's own keys.

### Substack custom domains

Substack publications can use custom domains (e.g. `blog.ai-futures.org`). Two strategies handle this:

1. **Query param auto-detection** — Substack email/share links always include `post_id` in the query string. Any URL with a `post_id` param is treated as Substack with zero config.
2. **Known domains list** — `SUBSTACK_CUSTOM_DOMAINS` in `providers/substack.ts` for direct visits without query params. Add new hostnames as needed.

## Providers

### Spotify and YouTube

- Spotify uses the Web API with client credentials (`SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`); YouTube uses the Data API v3 (`YOUTUBE_API_KEY`). All three are optional: without them the link fails to parse and nothing else does.
- An album's duration is the sum of its tracks'.

### Substack

- **API**: Substack's internal REST API (no auth needed)
- **Every link ends at `GET https://substack.com/api/v1/posts/by-id/{id}`**, which returns the post and its publication. The ID comes from, in order:
  1. the `post_id` query param
  2. an `/inbox/post/{id}` or `/home/post/p-{id}` path
  3. for a `/p/{slug}` path, `GET {origin}/api/v1/posts/{slug}` on the publication's own domain
- Tried and dropped: the archive search (`/api/v1/archive?search=`), since Substack rejects its `offset` parameter; and reading a post ID out of the page HTML, because the first ID on a page can belong to another post.
- **Duration logic**: if the post has an `audio_items` entry with `type === "voiceover"`, its duration (rounded to nearest 15 minutes) overrides the word-count-based reading time estimate (238 WPM)

### Unknown (fallback)

Fetches the page and reads its Open Graph tags (`og:title`, `og:description`, `og:image`). It has no duration.

## Deduplication

Links are deduplicated by URL at multiple layers:

- **Frontend prevention**: the add-link input in web popover, native editor, and command bar all reject a URL that already exists in the current links array.
- **Frontend build**: `dedupeLinks()` from `@kompose/state/link-meta-utils` is applied when assembling the `links` array before save/create. Later entries win when URLs collide.
- **Backend enforcement**: the task router applies `dedupeLinks` on both create and update before persisting.

## SSRF protection

Links come from users, so every fetch made while parsing one, by a resolver or the Open Graph fallback, goes through `send` in `packages/api/src/services/link-parser/fetch.ts`. It uses Effect's `HttpClient` (`effect/http`) over Node's `fetch`:

- Only `http://` and `https://` URLs whose host passes Better Auth's `isPublicRoutableHost` (`@better-auth/core/utils/host`): no private, loopback, link-local, shared, reserved or multicast IPv4 or IPv6 literal, including IPv6 forms that embed an IPv4 address (mapped, NAT64, 6to4, Teredo), and no `localhost` or cloud metadata names.
- `fetch` runs with `redirect: "manual"`, and `HttpClient.followRedirects` follows up to 5. The URL check sits inside it (`HttpClient.transform`), so each `Location` gets the same check before it's fetched. When a redirect changes origin, Effect drops `Authorization` and `Cookie`.
- Trace headers (`traceparent`, `b3`) are turned off, so they don't reach other people's servers. Each hop still gets a client span. A secret in a query string goes in `urlParams` as `Redacted` (the YouTube key), which keeps it out of spans and error messages.
- Hostnames are resolved by `publicOnlyLookup`, the `lookup` of the undici `Agent` the fetch uses. It runs when the connection is made, with `dns.lookup(host, { all: true })` (A, AAAA and `/etc/hosts`), and fails unless every address is public. The check is on the addresses the socket connects to, so DNS rebinding between a check and the connect isn't possible. Node only; Bun's fetch ignores the dispatcher, but the app runs on Node.

`fetch.test.ts` covers the lookup, the redirect checks, the dropped `Authorization` and the missing trace headers (with a stubbed `fetch`).
