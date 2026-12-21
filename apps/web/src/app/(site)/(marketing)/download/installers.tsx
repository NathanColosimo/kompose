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

interface Installer {
  details: string;
  label: string;
  url: string;
}

function useInstaller(links: DownloadLinks): Installer | null {
  const [platform, setPlatform] = useState<Platform | null>(null);
  useMountEffect(() =>
    setPlatform(detectPlatform(navigator.userAgent, navigator.maxTouchPoints))
  );
  const selected = platforms.find(({ id }) => id === platform);
  const url = platform && links[platform];
  if (!(selected && url)) {
    return null;
  }
  return {
    url,
    label:
      selected.id === "ios"
        ? "Get the iPhone app"
        : `Download for ${selected.name}`,
    details: selected.details,
  };
}

function InstallerLink({ installer }: { installer: Installer }) {
  return (
    <a className="btn" href={installer.url}>
      <Download size={18} />
      <span>
        {installer.label}
        <small>{installer.details}</small>
      </span>
    </a>
  );
}

export function DownloadActions({ links }: { links: DownloadLinks }) {
  const installer = useInstaller(links);
  return (
    <div className="actions">
      {installer ? (
        <>
          <InstallerLink installer={installer} />
          <Link href="/download">
            All platforms <ArrowUpRight size={15} />
          </Link>
        </>
      ) : (
        <>
          <Link className="btn" href="/download">
            <Download size={18} />
            Download Kompose
          </Link>
          <Link href="/login">
            Open web app <ArrowUpRight size={15} />
          </Link>
        </>
      )}
    </div>
  );
}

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
  const installer = useInstaller(links);
  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          <h1>Download Kompose</h1>
          {installer ? (
            <InstallerLink installer={installer} />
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
