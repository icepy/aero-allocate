import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Live Multichain Pool Scan | AeroScope",
  description:
    "Live multichain Aero pool screener tracking 48h fees, incentives, allocation power, and estimated rewards per 10k sAERO votes across Base, Optimism, Arbitrum, and more.",
  alternates: {
    canonical: "/screener",
  },
  openGraph: {
    title: "Live Multichain Pool Scan | AeroScope",
    description:
      "Live multichain Aero pool screener tracking 48h fees, incentives, allocation power, and estimated rewards per 10k sAERO votes.",
    url: "/screener",
  },
};

export default function ScreenerLayout({ children }: { children: ReactNode }) {
  return children;
}
