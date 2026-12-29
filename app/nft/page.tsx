"use client";

import { useT } from "../../lib/i18n";
import { NftHeader } from "./nft-header";
import { TokenIdForm } from "./token-id-form";

export default function NftIndexPage() {
  const t = useT();
  return (
    <div className="min-h-screen bg-background text-foreground">
      <NftHeader />

      <main className="mx-auto max-w-3xl px-4 pb-16 pt-6 sm:px-6">
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("Analyze a token id", "分析 token id")}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-accent-50">
          {t(
            "Enter an sAERO token id to view its single-NFT allocation report for the current year. Nothing is saved to your local ledger.",
            "输入 sAERO token id，查看其当前年度的单 NFT 分配报告。不会保存到你的本地账本。",
          )}
        </p>
        <div className="mt-6 rounded-2xl bg-accent-5 p-5">
          <TokenIdForm autoFocus />
        </div>
        <p className="mt-6 text-xs text-accent-50">
          {t(
            "Figures are by calendar year; cross-year history is not yet available.",
            "数字按自然年统计，跨年历史待补",
          )}
        </p>
      </main>
    </div>
  );
}
