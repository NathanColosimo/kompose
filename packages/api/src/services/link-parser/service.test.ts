import { afterAll, afterEach, expect, mock, spyOn, test } from "bun:test";
import { Effect } from "effect";

mock.module("@kompose/env", () => ({
  env: {
    SPOTIFY_CLIENT_ID: "fixture",
    SPOTIFY_CLIENT_SECRET: "fixture",
    YOUTUBE_API_KEY: "fixture",
  },
}));
const { LinkParserService } = await import("./service");
const { parseLink } = await Effect.runPromise(LinkParserService.make);

const fetchSpy = spyOn(globalThis, "fetch");
afterEach(() => fetchSpy.mockReset());
afterAll(() => fetchSpy.mockRestore());

const post = {
  canonical_url: "https://example.substack.com/p/hello",
  comment_count: 0,
  description: "A post",
  id: 42,
  post_date: "2026-01-01T00:00:00.000Z",
  publication_id: 7,
  reaction_count: 0,
  slug: "hello",
  title: "Hello",
  type: "newsletter",
  wordcount: 2380,
};
const publication = {
  author_id: 1,
  id: 7,
  name: "Example",
  subdomain: "example",
};

const requests = () => fetchSpy.mock.calls.map(([input]) => String(input));
/** Substack answers with a good post, except for these fields. */
const answerWith = (postFields: object, publicationFields: object) =>
  fetchSpy.mockResolvedValue(
    Response.json({
      post: { ...post, ...postFields },
      publication: { ...publication, ...publicationFields },
    })
  );

test("a /p/<slug> link asks the publication for the post's ID, then reads the post by ID", async () => {
  fetchSpy
    .mockResolvedValueOnce(Response.json({ id: 42 }))
    .mockResolvedValue(Response.json({ post, publication }));
  const meta = await Effect.runPromise(
    parseLink("https://example.substack.com/p/hello")
  );
  expect(requests()).toEqual([
    "https://example.substack.com/api/v1/posts/hello",
    "https://substack.com/api/v1/posts/by-id/42",
  ]);
  expect(meta).toMatchObject({
    authorName: "Example",
    durationSeconds: 900,
    title: "Hello",
    wordCount: 2380,
  });
});

test.each([
  "https://substack.com/home/post/p-42",
  "https://substack.com/inbox/post/42?post_id=",
  "https://example.org/p/other?post_id=42",
])(
  "Substack reads %s in one request and uses the canonical URL",
  async (url) => {
    fetchSpy.mockResolvedValue(Response.json({ post, publication }));
    const meta = await Effect.runPromise(parseLink(url));
    expect(meta).toMatchObject({ title: "Hello", url: post.canonical_url });
    expect(requests()).toEqual(["https://substack.com/api/v1/posts/by-id/42"]);
  }
);

test.each([
  ["an unknown type", { type: "video" }, {}],
  ["an empty custom domain", {}, { custom_domain: "" }],
  [
    "a voiceover that has only a length",
    { audio_items: [{ duration: 900, type: "voiceover" }], wordcount: 0 },
    {},
  ],
])(
  "Substack reads a post with %s",
  async (_, postFields, publicationFields) => {
    answerWith(postFields, publicationFields);
    expect(
      await Effect.runPromise(parseLink("https://substack.com/home/post/p-42"))
    ).toMatchObject({ authorName: "Example", durationSeconds: 900 });
  }
);

test.each([
  ["no title", { title: null }, {}],
  ["no publication name", {}, { name: null }],
  ["an empty cover URL", { cover_image: "" }, {}],
  ["an empty canonical URL", { canonical_url: "" }, {}],
])(
  "a Substack post with %s fails",
  async (_, postFields, publicationFields) => {
    const url = "https://substack.com/home/post/p-42";
    answerWith(postFields, publicationFields);
    await expect(Effect.runPromise(parseLink(url))).rejects.toMatchObject({
      _tag: "LinkParseError",
      url,
    });
  }
);

test("a mixed-case YouTube host resolves the video before Substack and keeps the pasted URL", async () => {
  const url = "https://WWW.YouTube.com/watch?post_id=42&v=aBcdEf-12_3";
  fetchSpy.mockResolvedValue(
    Response.json({
      items: [
        {
          contentDetails: { duration: "PT17M" },
          snippet: {
            channelTitle: "Music &amp; More",
            description: "Live",
            thumbnails: {},
            title: "A song",
          },
        },
      ],
    })
  );

  expect(await Effect.runPromise(parseLink(url))).toMatchObject({
    channelName: "Music & More",
    durationSeconds: 900,
    provider: "youtube",
    title: "A song",
    url,
  });
  const [request] = requests().map((href) => new URL(href));
  expect(request?.pathname).toBe("/youtube/v3/videos");
  expect(request?.searchParams.get("id")).toBe("aBcdEf-12_3");
});

test("a mixed-case Spotify host resolves the album before Substack and keeps the pasted URL", async () => {
  const url = "https://Open.Spotify.com/album/AbC123?post_id=42";
  fetchSpy
    .mockResolvedValueOnce(Response.json({ access_token: "fixture" }))
    .mockResolvedValue(
      Response.json({
        artists: [{ name: "A &amp; B" }],
        name: "Duets",
        tracks: { items: [{ duration_ms: 300_000 }, { duration_ms: 300_000 }] },
      })
    );

  expect(await Effect.runPromise(parseLink(url))).toMatchObject({
    artistName: "A & B",
    durationSeconds: 900,
    provider: "spotify",
    resourceType: "album",
    title: "Duets",
    url,
  });
  expect(requests()).toEqual([
    "https://accounts.spotify.com/api/token",
    "https://api.spotify.com/v1/albums/AbC123",
  ]);
});

test.each([
  "https://YouTube.com/watch?v=short",
  "https://youtu.be/aBcdEf!12_3",
  "https://YouTube.com/Shorts/aBcdEf-12_3",
  "https://open.spotify.com/track/",
  "https://open.spotify.com/playlist/AbC123",
  "https://Open.Spotify.com/TRACK/AbC123",
])(
  "uses Open Graph for an unsupported link or missing ID at %s",
  async (url) => {
    fetchSpy.mockResolvedValue(
      new Response('<meta property="og:title" content="News &amp; reviews">')
    );
    expect(await Effect.runPromise(parseLink(url))).toMatchObject({
      provider: "unknown",
      title: "News & reviews",
      url,
    });
    expect(requests()).toEqual([new URL(url).href]);
  }
);

test("a failed video lookup does not retry with Open Graph", async () => {
  const url = "https://youtu.be/aBcdEf-12_3";
  fetchSpy.mockResolvedValue(Response.json({ items: [] }));
  await expect(Effect.runPromise(parseLink(url))).rejects.toMatchObject({
    _tag: "LinkParseError",
    url,
  });
  expect(fetchSpy).toHaveBeenCalledTimes(1);
});

test("a recognized Substack link without a slug or ID fails before fetching", async () => {
  const url = "https://example.substack.com/about";
  await expect(Effect.runPromise(parseLink(url))).rejects.toMatchObject({
    _tag: "LinkParseError",
    url,
  });
  expect(fetchSpy).not.toHaveBeenCalled();
});
