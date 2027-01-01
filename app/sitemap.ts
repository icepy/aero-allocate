import type { MetadataRoute } from "next";
import ecosystemData from "../public/data/ecosystem.json";

const SITE_URL = "https://aero.varlab.dev";

export default function sitemap(): MetadataRoute.Sitemap {
  const ecosystemLastModified =
    typeof ecosystemData.updatedAt === "string" && ecosystemData.updatedAt
      ? ecosystemData.updatedAt
      : undefined;

  return [
    {
      url: SITE_URL,
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: `${SITE_URL}/ecosystem`,
      lastModified: ecosystemLastModified,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: `${SITE_URL}/screener`,
      changeFrequency: "daily",
      priority: 0.8,
    },
    {
      url: `${SITE_URL}/nft`,
      changeFrequency: "weekly",
      priority: 0.7,
    },
  ];
}
