/**
 * How the router reads a query and writes it back into the address bar. Its
 * own way treats values as JSON, which turns `1e5` into `100000` and joins
 * repeated names. That breaks the signed query Better Auth puts on /login and
 * /oauth/consent, so here every value stays the text it is.
 */
export function parseSearch(search: string) {
  const query = new URLSearchParams(search);
  return Object.fromEntries(
    [...new Set(query.keys())].map((name) => {
      const values = query.getAll(name);
      return [name, values.length > 1 ? values : values[0]];
    })
  );
}

export function stringifySearch(
  search: Record<string, string | string[] | undefined>
) {
  const query = new URLSearchParams(
    Object.entries(search).flatMap(([name, value]) =>
      [value ?? []].flat().map((item) => [name, item])
    )
  ).toString();
  return query && `?${query}`;
}
