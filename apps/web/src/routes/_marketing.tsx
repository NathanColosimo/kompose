import {
  createFileRoute,
  Link,
  Outlet,
  useLocation,
} from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { ArrowUpRight, Menu, Moon, Sun, X } from "lucide-react";
import { useState } from "react";
import { getDownloads } from "@/components/marketing/downloads";
import { repositoryUrl } from "@/components/marketing/platform";
import { MarketingTheme } from "@/components/marketing/screenshot";
import "@/components/marketing/marketing.css";

const loadDownloads = createServerFn().handler(getDownloads);

export const Route = createFileRoute("/_marketing")({
  component: MarketingLayout,
  loader: () => loadDownloads(),
  staleTime: Number.POSITIVE_INFINITY,
});

function Brand() {
  return (
    <Link className="brand" to="/">
      <img alt="" height={32} src="/favicon.ico" width={32} />
      Kompose
    </Link>
  );
}

function Navigation() {
  const pathname = useLocation({ select: (location) => location.pathname });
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
        <Link hash="features" onClick={close} to="/">
          Features
        </Link>
        <a href="/docs">Docs</a>
        <a href={repositoryUrl}>
          GitHub <ArrowUpRight size={14} />
        </a>
        <Link onClick={close} to="/login">
          Web app <ArrowUpRight size={14} />
        </Link>
        <Link onClick={close} to="/download">
          Download
        </Link>
      </nav>
    </>
  );
}

function MarketingLayout() {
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
      <MarketingTheme value={theme}>
        <Outlet />
      </MarketingTheme>
      <footer className="wrap">
        <Brand />
        <a href={repositoryUrl}>GitHub</a>
        <a href="/docs">Docs</a>
        <Link to="/privacy">Privacy</Link>
        <Link to="/terms">Terms</Link>
      </footer>
    </div>
  );
}
