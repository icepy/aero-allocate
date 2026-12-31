"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getNftSnapshot } from "../../../lib/store";
import { LEDGER_VERSION, type LedgerFile } from "../../../lib/ledger/engine";
import { buildNftAnalytics } from "../../../lib/analytics";
import { useT } from "../../../lib/i18n";
import { AppHeader } from "../../_components/app-header";
import { AnalyticsReportContent } from "../../analytics/[year]/analytics-view";

const MIN_YEAR = 2026;

function ChevronIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden className={className}>
      <path
        d="m4 6 4 4 4-4"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function buildYearOptions(): number[] {
  const current = Math.max(MIN_YEAR, new Date().getFullYear());
  const list: number[] = [];
  for (let y = current; y >= MIN_YEAR; y--) list.push(y);
  return list;
}

export function NftReportView({
  tokenId,
  initialYear,
}: {
  tokenId: string;
  initialYear?: number;
}) {
  const t = useT();
  const router = useRouter();
  const [year, setYear] = useState<number>(initialYear ?? MIN_YEAR);
  const [years, setYears] = useState<number[]>(() =>
    initialYear && initialYear > MIN_YEAR ? [initialYear, MIN_YEAR] : [MIN_YEAR],
  );
  const [loaded, setLoaded] = useState(false);
  const [ledger, setLedger] = useState<LedgerFile | null>(null);
  const [outdated, setOutdated] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const list = buildYearOptions();
    setYears(list);
    if (initialYear != null) {
      setYear(initialYear);
    } else {
      setYear(list[0]!);
    }
  }, [initialYear]);

  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    setLedger(null);
    setOutdated(false);
    setError("");

    async function load() {
      try {
        const cached = await getNftSnapshot(year, tokenId);
        if (cancelled) return;
        if (cached) {
          if (
            cached.version !== LEDGER_VERSION ||
            cached.data?.version !== LEDGER_VERSION
          ) {
            setOutdated(true);
          } else {
            setLedger(cached.data);
          }
        }
        setLoaded(true);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
          setLoaded(true);
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [tokenId, year]);

  const report = useMemo(() => {
    if (!ledger) return null;
    try {
      return buildNftAnalytics(ledger, tokenId);
    } catch {
      return null;
    }
  }, [ledger, tokenId]);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <AppHeader
        subtitle={`${t("Single-NFT Analytics", "单 NFT 历史分析")} · ${year}`}
      />

      <main className="mx-auto max-w-7xl space-y-6 px-4 pb-16 pt-6 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-accent-5 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/nft"
              className="rounded-lg bg-accent-10 px-2.5 py-1 text-xs font-medium text-accent-50 transition-colors hover:text-foreground"
            >
              {t("← All NFTs", "← 全部查询")}
            </Link>
            <h1 className="font-mono text-base font-semibold">#{tokenId}</h1>
            <div className="relative">
              <select
                aria-label={t("Year", "年份")}
                value={year}
                onChange={(e) =>
                  router.push(`/nft/${tokenId}?year=${Number(e.target.value)}`)
                }
                className="h-8 w-24 appearance-none rounded-lg border border-accent-20 bg-background pl-3 pr-7 text-xs font-medium tabular-nums outline-none transition-colors focus:border-brand-40"
              >
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
              <ChevronIcon className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-accent-50" />
            </div>
          </div>
        </div>

        {error && (
          <div className="rounded-xl bg-red-50/10 px-4 py-3 text-xs text-red-50">
            {t("Failed to load: ", "加载失败：")}
            {error}
          </div>
        )}

        {!loaded && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="skeleton h-28 rounded-2xl" />
            <div className="skeleton h-28 rounded-2xl" />
            <div className="skeleton h-28 rounded-2xl" />
            <div className="skeleton h-28 rounded-2xl" />
          </div>
        )}

        {loaded && !error && !ledger && (
          <div className="rounded-2xl border border-dashed border-accent-20 py-16 text-center">
            <p className="text-sm text-accent-50">
              {outdated
                ? t(
                    `Cached data for #${tokenId} (${year}) uses an older schema. Please re-sync on the NFT query page.`,
                    `#${tokenId}（${year} 年）的本地缓存版本已过期，请返回单 NFT 查询页重新同步。`,
                  )
                : t(
                    `No local data found for #${tokenId} in ${year}. Please sync it on the NFT query page first.`,
                    `本地尚无 #${tokenId} 在 ${year} 年的数据，请先在单 NFT 查询页同步。`,
                  )}
            </p>
            <Link
              href="/nft"
              className="mt-4 inline-flex items-center rounded-xl bg-brand-40 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-brand-50"
            >
              {t("Back to NFT query", "返回单 NFT 查询页")}
            </Link>
          </div>
        )}

        {ledger && report && (
          <AnalyticsReportContent
            ledger={ledger}
            report={report}
            selectedTokenId={tokenId}
          />
        )}
      </main>
    </div>
  );
}
