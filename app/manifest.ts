import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "UPCI Overcomers Church",
    short_name: "Overcomers",
    start_url: "/portal",
    display: "standalone",
    theme_color: "#17171b",
    background_color: "#f7f7f9",
    icons: [
      { src: "/overcomers/app-icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/overcomers/app-icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  };
}
