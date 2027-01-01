import type { Metadata } from "next";
import { Analytics } from "@vercel/analytics/next";
import { Inter } from "next/font/google";
import ogImage from "./og-image.jpeg";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL("https://aero.varlab.dev"),
  title: "AeroScope - sAERO allocation ledger, NFT analytics & live multichain pool scan.",
  description: "Independent on-chain ledger, historical analytics, and live pool screener for sAERO NFTs",
  alternates: {
    canonical: "/",
  },
  openGraph: {
    type: "website",
    siteName: "AeroScope",
    url: "/",
    images: [{ url: ogImage.src, width: ogImage.width, height: ogImage.height }],
    title: "AeroScope - sAERO allocation ledger, NFT analytics & live multichain pool scan.",
    description: "Independent on-chain ledger, historical analytics, and live pool screener for sAERO NFTs",
  },
  twitter: {
    card: "summary_large_image",
    images: [ogImage.src],
    title: "AeroScope - sAERO allocation ledger, NFT analytics & live multichain pool scan.",
    description: "Independent on-chain ledger, historical analytics, and live pool screener for sAERO NFTs",
  },
};

const SITE_JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "@id": "https://aero.varlab.dev/#website",
      name: "AeroScope",
      url: "https://aero.varlab.dev",
      description:
        "Independent on-chain sAERO allocation ledger, single-NFT historical analytics, live multichain pool screener, and Aero ecosystem directory.",
    },
    {
      "@type": "SoftwareApplication",
      "@id": "https://aero.varlab.dev/#app",
      name: "AeroScope",
      url: "https://aero.varlab.dev",
      applicationCategory: "FinanceApplication",
      operatingSystem: "Web",
      offers: {
        "@type": "Offer",
        price: "0",
        priceCurrency: "USD",
      },
      description:
        "Local-first, no-wallet-connect on-chain analytics tool for sAERO holders to reconstruct yearly multichain votes, monthly fee and incentive rewards, idle voting power, and live pool yields.",
    },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col bg-background text-foreground">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(SITE_JSON_LD).replace(/</g, "\\u003c"),
          }}
        />
        {children}
        <Analytics />
      </body>
    </html>
  );
}
