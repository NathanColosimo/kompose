import { expect, onTestFinished, spyOn, test } from "bun:test";
import { desktopLinks, getDownloads, iPhoneLink } from "./downloads";
import { detectPlatform } from "./platform";

test("uses the correct installer even on mobile browsers with desktop user agents", () => {
  expect(
    detectPlatform("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0)
  ).toBe("mac");
  expect(
    detectPlatform("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5)
  ).toBe("ios");
  expect(detectPlatform("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)", 5)).toBe(
    "ios"
  );
  expect(detectPlatform("Mozilla/5.0 (Windows NT 10.0; Win64; x64)", 0)).toBe(
    "windows"
  );
  expect(detectPlatform("Mozilla/5.0 (X11; Linux x86_64)", 0)).toBe("linux");
  expect(
    detectPlatform("Mozilla/5.0 (Linux; Android 16; Pixel)", 5)
  ).toBeNull();
  expect(detectPlatform("Mozilla/5.0 (X11; CrOS x86_64)", 0)).toBeNull();
});

test("only offers installers published for the current release", () => {
  const base =
    "https://github.com/NathanColosimo/kompose/releases/download/v0.2.21/Kompose-0.2.21-";
  const release = {
    tag_name: "v0.2.21",
    assets: [
      { name: "Kompose-0.2.21-arm64.zip" },
      { name: "Kompose-0.2.21-arm64.dmg" },
      { name: "Kompose-0.2.21-x64.exe.blockmap" },
      { name: "Kompose-0.2.20-x86_64.AppImage" },
    ],
  };
  expect(desktopLinks(release)).toEqual({ mac: `${base}arm64.dmg` });
  release.assets.push(
    { name: "Kompose-0.2.21-x64.exe" },
    { name: "Kompose-0.2.21-x86_64.AppImage" }
  );
  expect(desktopLinks(release)).toEqual({
    mac: `${base}arm64.dmg`,
    windows: `${base}x64.exe`,
    linux: `${base}x86_64.AppImage`,
  });
});

test("keeps the web fallback until a storefront lists Kompose", () => {
  expect(iPhoneLink({ results: [] })).toBeUndefined();
  expect(iPhoneLink({ results: [{ trackId: 6_758_686_785 }] })).toBe(
    "https://apps.apple.com/app/id6758686785"
  );
});

test("a store outage leaves the other downloads available", async () => {
  const request = spyOn(globalThis, "fetch");
  onTestFinished(() => request.mockRestore());

  request
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(
      Response.json({ results: [{ trackId: 6_758_686_785 }] })
    );
  const mobile = await getDownloads();
  expect(mobile.desktopUnavailable).toBe(true);
  expect(mobile.links.ios).toBe("https://apps.apple.com/app/id6758686785");

  request
    .mockResolvedValueOnce(
      Response.json({
        tag_name: "v0.2.20",
        assets: [{ name: "Kompose-0.2.20-arm64.dmg" }],
      })
    )
    .mockRejectedValueOnce(new Error("Store unavailable"));
  const desktop = await getDownloads();
  expect(desktop.storeUnavailable).toBe(true);
  expect(desktop.links.mac).toEndWith("/v0.2.20/Kompose-0.2.20-arm64.dmg");
});
