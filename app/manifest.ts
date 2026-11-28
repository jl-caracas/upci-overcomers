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
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
  };
}
