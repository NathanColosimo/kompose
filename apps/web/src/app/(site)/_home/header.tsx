import { ArrowUpRight } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import "./public.css";

export function PublicHeader() {
  return (
    <header className="nav" data-desktop-drag-region>
      <div className="wrap" data-window-controls-inset>
        <a className="skip-link" href="#top">
          Skip to content
        </a>
        <Link className="brand" href="/">
          <Image
            alt=""
            height={36}
            loading="eager"
            src="/favicon.ico"
            unoptimized
            width={36}
          />
          Kompose
        </Link>
        <nav aria-label="Main">
          <Link className="section-link" href="/#demo">
            How it works
          </Link>
          <Link className="section-link" href="/#integrations">
            Integrations
          </Link>
          <a className="section-link" href="/docs">
            Docs
          </a>
          <Link href="/download" prefetch={false}>
            Download
          </Link>
          <Link href="/login">
            Sign in <ArrowUpRight size={15} />
          </Link>
        </nav>
      </div>
    </header>
  );
}
