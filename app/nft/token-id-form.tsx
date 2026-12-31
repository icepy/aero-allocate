"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useT } from "../../lib/i18n";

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

export function TokenIdForm({
  autoFocus = false,
  placeholder,
  initialTokenId = "",
  initialYear,
  disabled = false,
  busy = false,
  onAnalyze,
}: {
  autoFocus?: boolean;
  placeholder?: string;
  initialTokenId?: string;
  initialYear?: number;
  disabled?: boolean;
  busy?: boolean;
  onAnalyze?: (tokenId: string, year: number) => void;
}) {
  const router = useRouter();
  const t = useT();
  const fallbackYear =
    initialYear && initialYear >= MIN_YEAR ? initialYear : MIN_YEAR;
  const [years, setYears] = useState<number[]>([fallbackYear]);
  const [value, setValue] = useState(initialTokenId);
  const [year, setYear] = useState<number>(fallbackYear);
  const [error, setError] = useState("");

  useEffect(() => {
    const list = buildYearOptions();
    setYears(list);
    if (!initialYear || initialYear < MIN_YEAR) {
      setYear(list[0]!);
    }
  }, [initialYear]);

  function submit() {
    if (disabled || busy) return;
    const id = value.trim();
    if (!/^\d+$/.test(id)) {
      setError(t("Token id must be a number", "Token id 必须是数字"));
      return;
    }
    setError("");
    if (onAnalyze) {
      onAnalyze(id, year);
    } else {
      router.push(`/nft/${id}?year=${year}`);
    }
  }

  return (
    <div>
      <div className="flex flex-col gap-2.5 sm:flex-row">
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") submit();
          }}
          placeholder={placeholder ?? t("NFT ID, e.g. 30285", "输入 NFT ID，例如 30285")}
          inputMode="numeric"
          spellCheck={false}
          autoComplete="off"
          autoFocus={autoFocus}
          disabled={disabled || busy}
          className="h-[42px] flex-1 rounded-xl border border-accent-20 bg-background px-3.5 font-mono text-sm outline-none transition-colors placeholder:text-accent-40 focus:border-brand-40 disabled:cursor-not-allowed disabled:opacity-60"
        />
        <div className="relative shrink-0">
          <select
            aria-label={t("Year", "年份")}
            value={year}
            disabled={disabled || busy}
            onChange={(e) => setYear(Number(e.target.value))}
            className="h-[42px] w-full appearance-none rounded-xl border border-accent-20 bg-background pl-3.5 pr-9 text-sm font-medium tabular-nums outline-none transition-colors focus:border-brand-40 disabled:cursor-not-allowed disabled:opacity-60 sm:w-28"
          >
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
          <ChevronIcon className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-accent-50" />
        </div>
        <button
          type="button"
          onClick={submit}
          disabled={disabled || busy || !/^\d+$/.test(value.trim())}
          className="inline-flex h-[42px] items-center justify-center rounded-xl bg-brand-40 px-5 text-sm font-medium text-white transition-colors hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? t("Syncing…", "同步中…") : t("Analyze", "分析")}
        </button>
      </div>
      {error && <p className="mt-1.5 text-xs text-red-50">{error}</p>}
    </div>
  );
}
