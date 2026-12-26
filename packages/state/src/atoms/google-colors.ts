import { normalizeGoogleColors } from "@kompose/google-cal/colors";
import type { Colors } from "@kompose/google-cal/schema";
import { queryOptions } from "@tanstack/react-query";
import { atom } from "jotai";
import { atomFamily } from "jotai-family";
import { atomWithQuery } from "jotai-tanstack-query";
import type { StateConfig } from "../config";
import { getStateConfig } from "../config";
import { getGoogleColorsQueryKey } from "../google-calendar-query-keys";

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

export function googleColorsQuery(
  orpc: StateConfig["orpc"],
  accountId: string
) {
  return queryOptions<Colors>({
    // Palettes change rarely; keep them through unmounted calendar views.
    gcTime: ONE_DAY_MS,
    queryFn: () => orpc.googleCal.colors.list({ accountId }),
    queryKey: getGoogleColorsQueryKey(accountId),
    staleTime: ONE_DAY_MS,
  });
}

const googleColorsAtomFamily = atomFamily((accountId: string) =>
  atomWithQuery((get) => googleColorsQuery(getStateConfig(get).orpc, accountId))
);

// Query state updates recompute the derived atom; reuse the normalized palette
// for the same data so consumers keep stable references.
const normalizedPalettes = new WeakMap<Colors, Colors>();

function normalizedPalette(data: Colors): Colors {
  const cached = normalizedPalettes.get(data);
  if (cached) {
    return cached;
  }
  const normalized = normalizeGoogleColors(data);
  normalizedPalettes.set(data, normalized);
  return normalized;
}

export const normalizedGoogleColorsAtomFamily = atomFamily(
  (accountId: string) =>
    atom((get) => {
      const { data } = get(googleColorsAtomFamily(accountId));
      return data ? normalizedPalette(data) : data;
    })
);
