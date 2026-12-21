import type { Metadata } from "next";
import Link from "next/link";
import { PublicHeader } from "../_home/header";
import { getDownloads } from "./downloads";
import { Installers } from "./installers";
import "./download.css";

export const metadata: Metadata = {
  title: "Download Kompose for Mac, Windows, Linux and iPhone",
  description:
    "Download Kompose for your computer or iPhone, or use the web app in your browser.",
};

export const revalidate = 900;

export default async function DownloadPage() {
  const downloads = await getDownloads();
  return (
    <div className="daylight download">
      <PublicHeader />
      <main id="top">
        <Installers {...downloads} />
      </main>
      <footer className="wrap legal">
        <span>© Kompose</span>
        <a href="/docs">Docs</a>
        <Link href="/privacy">Privacy</Link>
        <Link href="/terms">Terms</Link>
      </footer>
    </div>
  );
}
