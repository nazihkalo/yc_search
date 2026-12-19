import type { MetadataRoute } from "next";

import { BRAND } from "../brand";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: BRAND.name, short_name: BRAND.name, description: BRAND.tagline,
    start_url: "/", display: "browser", background_color: "#ffffff", theme_color: "#151a16",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }, { src: "/apple-icon", sizes: "180x180", type: "image/png" }],
  };
}
