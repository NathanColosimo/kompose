import { createFileRoute, useLoaderData } from "@tanstack/react-router";
import { Installers } from "@/components/marketing/installers";
import "@/components/marketing/download.css";

export const Route = createFileRoute("/_marketing/download")({
  component: DownloadPage,
  head: () => ({
    meta: [
      { title: "Download Kompose for Mac, Windows, Linux and iPhone" },
      {
        content:
          "Download Kompose for your computer or iPhone, or use the web app in your browser.",
        name: "description",
      },
    ],
  }),
});

function DownloadPage() {
  const downloads = useLoaderData({ from: "/_marketing" });
  return (
    <main className="download" id="top">
      <Installers {...downloads} />
    </main>
  );
}
