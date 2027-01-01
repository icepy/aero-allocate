import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "sAERO NFT Analytics | AeroScope",
  description:
    "Inspect any single sAERO NFT by token ID: reconstruct yearly on-chain votes, monthly fee and incentive rewards, APR, and idle voting power locally in your browser.",
  alternates: {
    canonical: "/nft",
  },
  openGraph: {
    title: "sAERO NFT Analytics | AeroScope",
    description:
      "Inspect any single sAERO NFT by token ID: reconstruct yearly on-chain votes, monthly rewards, APR, and idle voting power locally in your browser.",
    url: "/nft",
  },
};

export default function NftLayout({ children }: { children: ReactNode }) {
  return children;
}
