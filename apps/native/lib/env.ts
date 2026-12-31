import { z } from "zod";

const TRAILING_SLASHES_PATTERN = /\/+$/u;

const serverUrl = z
  .url({ protocol: z.regexes.httpProtocol })
  .safeParse(process.env.EXPO_PUBLIC_SERVER_URL);

if (!serverUrl.success) {
  throw new Error(
    "EXPO_PUBLIC_SERVER_URL is required and must be an absolute HTTP(S) URL."
  );
}

export const env = {
  EXPO_PUBLIC_SERVER_URL: serverUrl.data.replace(TRAILING_SLASHES_PATTERN, ""),
};
