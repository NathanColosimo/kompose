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
import type { DownloadLinks, Platform } from "./platform";
import { detectPlatform } from "./platform";

const platforms = [
  { id: "mac", name: "Mac", details: "Apple silicon · DMG", icon: Laptop },
  { id: "windows", name: "Windows", details: "x64 · EXE", icon: Monitor },
  { id: "linux", name: "Linux", details: "x86-64 · AppImage", icon: Terminal },
  { id: "ios", name: "iPhone", details: "iOS · App Store", icon: Smartphone },
] as const;

export function Installers({
  links,
  releasesUrl,
  desktopUnavailable,
  storeUnavailable,
}: {
  links: DownloadLinks;
  releasesUrl: string;
  desktopUnavailable: boolean;
  storeUnavailable: boolean;
}) {
  const [platform, setPlatform] = useState<Platform | null>(null);
  useMountEffect(() =>
    setPlatform(detectPlatform(navigator.userAgent, navigator.maxTouchPoints))
  );
  const selected = platforms.find(({ id }) => id === platform);
  const url = platform && links[platform];
  return (
    <>
      <section className="download-hero">
        <div className="wrap">
          <h1>Download Kompose</h1>
          {selected && url ? (
            <>
              <a className="btn" href={url}>
                {selected.id === "ios"
                  ? "View on the App Store"
                  : `Download for ${selected.name}`}
                {selected.id === "ios" ? (
                  <ArrowUpRight size={18} />
                ) : (
                  <Download size={18} />
                )}
              </a>
              <p>{selected.details}</p>
            </>
          ) : (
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
            {platforms.map(({ id, name, details, icon: Icon }) => {
              const href = links[id];
              const fallback =
                id === "ios" && storeUnavailable
                  ? "Check back later"
                  : "Coming soon";
              return (
                <li key={id}>
                  <Icon aria-hidden size={22} />
                  <div>
                    <h3>{name}</h3>
                    <p>{details}</p>
                  </div>
                  {href && (
                    <a
                      aria-label={
                        id === "ios"
                          ? "Kompose on the App Store"
                          : `Download for ${name}`
                      }
                      href={href}
                    >
                      {id === "ios" ? (
                        <>
                          App Store <ArrowUpRight size={16} />
                        </>
                      ) : (
                        <>
                          Download <Download size={16} />
                        </>
                      )}
                    </a>
                  )}
                  {!href &&
                    (id !== "ios" && desktopUnavailable ? (
                      <a href={releasesUrl}>
                        GitHub <ArrowUpRight size={16} />
                      </a>
                    ) : (
                      <span>{fallback}</span>
                    ))}
                </li>
              );
            })}
          </ul>
          {links.linux && (
            <p>
              On Linux, integrate the AppImage with your desktop using
              AppImageLauncher so your browser can return to Kompose after
              sign-in.
            </p>
          )}
          <a className="releases" href={releasesUrl}>
            Release notes and earlier versions <ArrowUpRight size={16} />
          </a>
        </div>
      </section>
    </>
  );
}
