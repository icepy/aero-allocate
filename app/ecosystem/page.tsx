import type { Metadata } from "next";
import ecosystemData from "../../public/data/ecosystem.json";
import { EcosystemClient, type EcosystemData } from "./ecosystem-client";

export const metadata: Metadata = {
  title: "Ecosystem Map | AeroScope",
  description:
    "Curated directory of Aero and sAERO ecosystem tools: marketplaces, collateralized lending, allocation trackers, vote radars, and analytics dashboards.",
  alternates: {
    canonical: "/ecosystem",
  },
  openGraph: {
    title: "Ecosystem Map | AeroScope",
    description:
      "Curated directory of Aero and sAERO ecosystem tools: marketplaces, collateralized lending, allocation trackers, vote radars, and analytics dashboards.",
    url: "/ecosystem",
  },
};

export default function EcosystemPage() {
  const data = ecosystemData as EcosystemData;
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: "AeroScope Ecosystem Map",
    url: "https://aero.varlab.dev/ecosystem",
    description:
      "Curated directory of Aero and sAERO ecosystem tools: marketplaces, collateralized lending, allocation trackers, vote radars, and analytics dashboards.",
    ...(data.updatedAt ? { dateModified: data.updatedAt } : {}),
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: data.items.length,
      itemListElement: data.items.map((item, index) => ({
        "@type": "ListItem",
        position: index + 1,
        name: item.name,
        url: item.url,
        ...(item.description ? { description: item.description } : {}),
      })),
    },
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
        }}
      />
      <EcosystemClient data={data} />
    </>
  );
}
