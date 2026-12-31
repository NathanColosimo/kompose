import { parseSearchWith } from "@tanstack/react-router";

/** The default also reads values as JSON, which turns `1e5` into `100000`. */
export const parseSearch = parseSearchWith(String);

/**
 * TanStack writes one value per name. Better Auth's signed query on /login and
 * /oauth/consent repeats `ba_param`, and breaks if the address bar loses one.
 */
export function stringifySearch(
  search: Record<string, string | string[] | undefined>
) {
  const query = new URLSearchParams(
    Object.entries(search).flatMap(([name, value]) =>
      [value ?? []].flat().map((item) => [name, item])
    )
  );
  return query.size ? `?${query.toString()}` : "";
}
