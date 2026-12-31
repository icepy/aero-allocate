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

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col bg-background text-foreground">
        {children}
        <Analytics />
      </body>
    </html>
  );
}
