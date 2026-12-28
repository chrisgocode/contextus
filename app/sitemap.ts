import type { MetadataRoute } from "next";
import { guides, SITE_URL } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  return ["/", ...guides.map(({ path }) => path)].map((path) => ({
    url: `${SITE_URL}${path}`,
  }));
}
