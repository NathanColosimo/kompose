import { expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { DesktopShortcutSettings } from "./desktop-shortcut-settings";

test("no shortcut is checked until the desktop confirms one", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retryOnMount: false } },
  });
  const render = () =>
    renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <DesktopShortcutSettings />
      </QueryClientProvider>
    );

  expect(render()).not.toContain("checked=");
  // Server rendering registers the query but has no desktop bridge.
  const [shortcut] = client.getQueryCache().getAll();
  await expect(shortcut.fetch()).rejects.toThrow(
    "Could not load the command bar shortcut."
  );
  const failed = render();
  expect(failed).toContain('aria-busy="false"');
  expect(failed).toContain('value="cmd_or_ctrl_shift_k"');
  expect(failed).not.toContain("checked=");
});
