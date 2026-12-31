import { expect, mock, test } from "bun:test";
import {
  MutationObserver,
  onlineManager,
  QueryClient,
} from "@tanstack/react-query";
import { consentOptions } from "./consent-form";

test("offline consent fails privately without queuing the decision", async () => {
  const submit = mock()
    .mockRejectedValueOnce(new Error("private transport details"))
    .mockResolvedValueOnce({ error: { message: "Consent link expired" } });
  const client = new QueryClient();
  const consent = new MutationObserver(client, consentOptions(submit));
  const wasOnline = onlineManager.isOnline();
  try {
    onlineManager.setOnline(false);
    const request = consent.mutate(true);
    expect(consent.getCurrentResult().isPaused).toBe(false);
    await expect(request).rejects.toMatchObject({
      message: "Something went wrong. Try again.",
    });

    onlineManager.setOnline(true);
    await expect(consent.mutate(false)).rejects.toThrow("Consent link expired");
    expect(submit.mock.calls).toEqual([
      [{ accept: true }],
      [{ accept: false }],
    ]);
  } finally {
    onlineManager.setOnline(wasOnline);
    client.clear();
  }
});
