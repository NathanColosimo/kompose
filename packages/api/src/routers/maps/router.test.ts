import { afterAll, afterEach, expect, mock, spyOn, test } from "bun:test";
import { call } from "@orpc/server";
import { Context } from "effect";
import type { Context as RequestContext } from "../../context";
import { allowRequest } from "../redis-fixture.test";

process.env.SKIP_ENV_VALIDATION ??= "1";
mock.module("@kompose/redis", () => ({
  redis: { eval: allowRequest },
}));
const { mapsRouter } = await import("./router");

// Maps only needs the user's ID and no Effect services.
const context = {
  "effect/context": Context.empty(),
  user: { id: "maps-test" },
} as RequestContext;
const search = (query: string) =>
  call(mapsRouter.search, { query }, { context });
const fetchSpy = spyOn(globalThis, "fetch");
afterEach(() => fetchSpy.mockReset());
afterAll(() => fetchSpy.mockRestore());

const badGateway = {
  code: "BAD_GATEWAY",
  defined: true,
  message: "Place search failed. Try again.",
};

test("maps.search returns BAD_GATEWAY when Places is unreachable", async () => {
  const cause = new TypeError("offline");
  fetchSpy.mockRejectedValue(cause);
  await expect(search("park")).rejects.toMatchObject({
    ...badGateway,
    cause: { cause },
  });
});

test.each([
  ["malformed JSON", new Response("{")],
  ["invalid suggestions", Response.json({ suggestions: 1 })],
  ["a provider error", Response.json({ message: "provider error" })],
])("maps.search returns BAD_GATEWAY for a 200 with %s", async (_, response) => {
  fetchSpy.mockResolvedValue(response);
  await expect(search("park")).rejects.toMatchObject(badGateway);
});

test("maps.search skips Places for a short trimmed query", async () => {
  fetchSpy.mockResolvedValue(Response.json({}));
  expect(await search(" x ")).toEqual([]);
  expect(fetchSpy).not.toHaveBeenCalled();
});

test("maps.search keeps HTTP error details in the cause", async () => {
  fetchSpy.mockResolvedValue(
    Response.json({ error: { message: "quota" } }, { status: 429 })
  );
  await expect(search("park")).rejects.toMatchObject({
    ...badGateway,
    cause: { message: "Places API error (429): quota" },
  });
});

test("maps.search trims the query and falls back to the place resource and structured text", async () => {
  fetchSpy.mockResolvedValue(
    Response.json({
      suggestions: [
        {},
        {
          placePrediction: {
            place: "places/id",
            placeId: "",
            structuredFormat: { mainText: { text: "Park" } },
          },
        },
      ],
    })
  );
  expect(await search(" park ")).toEqual([
    { description: "Park", placeId: "id", primary: "Park" },
  ]);
  expect(JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body))).toEqual({
    input: "park",
  });
});
