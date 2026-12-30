"use client";

import { ArrowUpRight, Menu, Moon, Sun, X } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useState } from "react";
import { repositoryUrl } from "./download/platform";
import { MarketingTheme } from "./screenshot";
import "./marketing.css";

function Brand() {
  return (
    <Link className="brand" href="/">
      <Image
        alt=""
        height={32}
        loading="eager"
        src="/favicon.ico"
        unoptimized
        width={32}
      />
      Kompose
    </Link>
  );
}

function Navigation() {
  const pathname = usePathname();
  const [openPath, setOpenPath] = useState<string | null>(null);
  const open = openPath === pathname;

  function close() {
    setOpenPath(null);
  }

  // Forget the old path so Back cannot reopen the menu.
  if (openPath !== null && !open) {
    close();
  }

  return (
    <>
      <button
        aria-controls="navigation"
        aria-expanded={open}
        aria-label="Navigation menu"
        className="menu"
        onClick={open ? close : () => setOpenPath(pathname)}
        type="button"
      >
        {open ? <X size={20} /> : <Menu size={20} />}
      </button>
      <nav aria-label="Main" data-open={open} id="navigation">
        <Link href="/#features" onNavigate={close}>
          Features
        </Link>
        <a href="/docs">Docs</a>
        <a href={repositoryUrl}>
          GitHub <ArrowUpRight size={14} />
        </a>
        <Link href="/login" onNavigate={close}>
          Web app <ArrowUpRight size={14} />
        </Link>
        <Link href="/download" onNavigate={close}>
          Download
        </Link>
      </nav>
    </>
  );
}

export default function MarketingLayout({ children }: { children: ReactNode }) {
  // Keep this preference local to the public pages. The app has its own theme.
  const [light, setLight] = useState(false);
  const theme = light ? "light" : "dark";
  return (
    <div className="marketing" data-theme={theme}>
      <header data-desktop-drag-region>
        <div className="wrap" data-window-controls-inset>
          <a className="skip-link" href="#top">
            Skip to content
          </a>
          <Brand />
          <Navigation />
          <button
            aria-label={
              light ? "Switch to dark theme" : "Switch to light theme"
            }
            onClick={() => setLight(!light)}
            type="button"
          >
            {light ? <Moon size={18} /> : <Sun size={18} />}
          </button>
        </div>
      </header>
      <MarketingTheme value={theme}>{children}</MarketingTheme>
      <footer className="wrap">
        <Brand />
        <a href={repositoryUrl}>GitHub</a>
        <a href="/docs">Docs</a>
        <Link href="/privacy">Privacy</Link>
        <Link href="/terms">Terms</Link>
      </footer>
    </div>
  );
}
