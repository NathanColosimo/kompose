"use client";

import {
  ArrowUpRight,
  Download,
  Laptop,
  Monitor,
  Smartphone,
  Terminal,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useMountEffect } from "@/hooks/use-mount-effect";
import type { getDownloads } from "./downloads";
import type { DownloadLinks, Platform } from "./platform";
import { detectPlatform } from "./platform";

const platforms = [
  { id: "mac", name: "Mac", details: "Apple silicon · DMG", icon: Laptop },
  { id: "windows", name: "Windows", details: "x64 · EXE", icon: Monitor },
  { id: "linux", name: "Linux", details: "x86-64 · AppImage", icon: Terminal },
  { id: "ios", name: "iPhone", details: "iOS · App Store", icon: Smartphone },
] as const;

type Downloads = Awaited<ReturnType<typeof getDownloads>>;

function useInstallerLink(links: DownloadLinks) {
  const [platform, setPlatform] = useState<Platform | null>(null);
  useMountEffect(() =>
    setPlatform(detectPlatform(navigator.userAgent, navigator.maxTouchPoints))
  );
  const selected = platforms.find(({ id }) => id === platform);
  const href = platform && links[platform];
  if (!(selected && href)) {
    return null;
  }
  return (
    <a className="btn" href={href}>
      <Download size={18} />
      <span>
        {platform === "ios"
          ? "Get the iPhone app"
          : `Download for ${selected.name}`}
        <small>{selected.details}</small>
      </span>
    </a>
  );
}

export function DownloadActions({ links }: { links: DownloadLinks }) {
  const installer = useInstallerLink(links);
  return (
    <div className="actions">
      {installer ?? (
        <Link className="btn" href="/download">
          <Download size={18} />
          Download Kompose
        </Link>
      )}
      <Link href={installer ? "/download" : "/login"}>
        {installer ? "All platforms" : "Open web app"}{" "}
        <ArrowUpRight size={15} />
      </Link>
    </div>
  );
}

function platformLink(
  { id, name }: (typeof platforms)[number],
  downloads: Downloads
) {
  const { links, desktopUnavailable, releasesUrl, storeUnavailable } =
    downloads;
  const href = links[id];
  if (id === "ios") {
    return href ? (
      <a aria-label="Kompose on the App Store" href={href}>
        App Store <ArrowUpRight size={16} />
      </a>
    ) : (
      <span>{storeUnavailable ? "Check back later" : "Coming soon"}</span>
    );
  }
  if (href) {
    return (
      <a aria-label={`Download for ${name}`} href={href}>
        Download <Download size={16} />
      </a>
    );
  }
  return desktopUnavailable ? (
    <a href={releasesUrl}>
      GitHub <ArrowUpRight size={16} />
    </a>
  ) : (
    <span>Coming soon</span>
  );
}

export function Installers(downloads: Downloads) {
  const installer = useInstallerLink(downloads.links);
  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          <h1>Download Kompose</h1>
          {installer ?? (
            <Link className="btn" href="/login">
              Open the web app <ArrowUpRight size={18} />
            </Link>
          )}
        </div>
      </section>
      <section aria-labelledby="platforms" className="platforms wrap">
        <div>
          <h2 id="platforms">All platforms</h2>
          <p>
            Prefer a browser? <Link href="/login">Use Kompose on the web</Link>.
          </p>
        </div>
        <div>
          <ul>
            {platforms.map((platform) => {
              const { id, icon: Icon, name, details } = platform;
              return (
                <li key={id}>
                  <Icon aria-hidden size={22} />
                  <div>
                    <h3>{name}</h3>
                    <p>{details}</p>
                  </div>
                  {platformLink(platform, downloads)}
                </li>
              );
            })}
          </ul>
          {downloads.links.linux && (
            <p>
              On Linux, integrate the AppImage with your desktop using
              AppImageLauncher so your browser can return to Kompose after
              sign-in.
            </p>
          )}
          <a className="releases" href={downloads.releasesUrl}>
            Release notes and earlier versions <ArrowUpRight size={16} />
          </a>
        </div>
      </section>
    </>
  );
}
