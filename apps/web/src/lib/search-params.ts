import { parseSearchWith } from "@tanstack/react-router";

/** Keeps values as text. The default reads JSON, so `1e5` becomes `100000`. */
export const parseSearch = parseSearchWith(String);

/**
 * TanStack writes one value per name. Better Auth's signed query on /login and
 * /oauth/consent repeats `ba_param`, and breaks if the address bar loses one.
 */
export function stringifySearch(search: Record<string, unknown>) {
  const query = new URLSearchParams(
    Object.entries(search).flatMap(([name, value]) =>
      [value ?? []].flat().map((item) => [name, String(item)])
    )
  );
  return query.size ? `?${query}` : "";
}
