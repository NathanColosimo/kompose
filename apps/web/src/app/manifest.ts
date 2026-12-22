import type { MetadataRoute } from "next";

/**
 * Makes a phone open Kompose from the Home Screen as an app of its own, without
 * the browser's bars.
 */
export default function manifest(): MetadataRoute.Manifest {
  const icon = {
    sizes: "512x512",
    src: "/apple-icon.png",
    type: "image/png",
  };
  return {
    display: "standalone",
    // Android cuts a maskable icon to its own shape, and frames any other.
    icons: [icon, { ...icon, purpose: "maskable" }],
    name: "Kompose",
    start_url: "/dashboard",
  };
}
