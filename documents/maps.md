# Maps & Location Search

Location search is `maps.search` (`packages/api/src/routers/maps/router.ts`),
a server route over Google's **Places API (New)** autocomplete
(`POST https://places.googleapis.com/v1/places:autocomplete`). The key,
`GOOGLE_MAPS_API_KEY`, is server-side and never ships to a client.

- The request's `X-Goog-FieldMask` names only the fields read
  (`placePrediction` `placeId`, `place`, `text` and `structuredFormat`).
  A new field needs adding there, or Google leaves it out.
- `placeId` comes from `placeId`, or from the end of the `place` resource
  name; `description` from `text.text`, or the main and secondary text.
- `useLocationSearch(query)` (`packages/state/src/hooks/use-location-search.ts`)
  debounces by 250 ms, sends nothing under 2 characters, and keeps the
  previous results while the next load. Give it what the person typed, never
  a saved or picked place: Google charges per request, and a failed one shows
  an error.
- Rate limit: 20 requests a minute per user, on top of the global limit
  ([services.md](./services.md#rate-limits)).
- `getMapsSearchUrl(location)` (`packages/state/src/locations.ts`) is the
  "open in maps" link beside a location field.
