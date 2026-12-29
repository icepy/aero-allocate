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
  title: "Aero Allocate - Reconstruct your yearly sAERO allocation ledger from on-chain data.",
  description: "On-chain ledger of sAERO voting power allocation and rewards",
  openGraph: {
    type: "website",
    siteName: "Aero Allocate",
    url: "/",
    images: [{ url: ogImage.src, width: ogImage.width, height: ogImage.height }],
    title: "Aero Allocate - Reconstruct your yearly sAERO allocation ledger from on-chain data.",
    description: "On-chain ledger of sAERO voting power allocation and rewards",
  },
  twitter: {
    card: "summary_large_image",
    images: [ogImage.src],
    title: "Aero Allocate - Reconstruct your yearly sAERO allocation ledger from on-chain data.",
    description: "On-chain ledger of sAERO voting power allocation and rewards",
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
