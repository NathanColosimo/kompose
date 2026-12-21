import type { Metadata } from "next";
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
    <main className="download" id="top">
      <Installers {...downloads} />
    </main>
  );
}
