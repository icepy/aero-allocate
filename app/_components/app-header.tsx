"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useT } from "../../lib/i18n";
import { SupportModal } from "../support-modal";
import iconImg from "../icon.png";

export function AeroMark({ className = "h-7 w-7" }: { className?: string }) {
  return (
    <img
      src={iconImg.src}
      alt=""
      aria-hidden="true"
      className={`${className} rounded-lg object-cover`}
    />
  );
}

export function AppHeader({
  subtitle,
  actions,
}: {
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  const t = useT();
  const pathname = usePathname() || "/";
  const [supportOpen, setSupportOpen] = useState(false);

  const navItems = [
    {
      href: "/",
      label: t("Annual Ledger", "年度账本"),
      active:
        pathname === "/" ||
        pathname.startsWith("/ledger") ||
        pathname.startsWith("/analytics"),
    },
    {
      href: "/nft",
      label: t("sAERO NFT", "sAERO NFT"),
      active: pathname === "/nft" || pathname.startsWith("/nft/"),
    },
    {
      href: "/screener",
      label: t("Live Scan", "实时扫描"),
      active: pathname === "/screener" || pathname.startsWith("/screener/"),
    },
    {
      href: "/ecosystem",
      label: t("Ecosystem Map", "生态地图"),
      active: pathname === "/ecosystem" || pathname.startsWith("/ecosystem/"),
    },
  ];

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-accent-10 bg-background/80 backdrop-blur-xl">
        <div className="mx-auto grid h-16 max-w-7xl grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Link href="/" className="flex shrink-0 items-center gap-2.5">
              <AeroMark className="h-7 w-7" />
              <span className="hidden text-[15px] font-semibold tracking-tight sm:inline">
                AeroScope
              </span>
            </Link>
            {subtitle && (
              <span className="hidden truncate text-xs text-accent-50 lg:inline">
                {subtitle}
              </span>
            )}
          </div>
          <nav
            aria-label={t("Primary navigation", "主导航")}
            className="flex shrink-0 items-center gap-1 justify-self-center rounded-full bg-accent-5 p-1"
          >
            {navItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  item.active
                    ? "bg-background text-foreground shadow-sm"
                    : "text-accent-50 hover:text-foreground"
                }`}
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="flex shrink-0 items-center gap-2 justify-self-end">
            {actions}
            <button
              type="button"
              onClick={() => setSupportOpen(true)}
              className="rounded-full bg-accent-5 px-3 py-1.5 text-xs font-medium transition-colors hover:bg-accent-10"
            >
              {t("♥ Support", "♥ 支持")}
            </button>
          </div>
        </div>
      </header>
      <SupportModal open={supportOpen} onClose={() => setSupportOpen(false)} />
    </>
  );
}
