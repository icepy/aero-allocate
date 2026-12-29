"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useT } from "../../lib/i18n";

export function TokenIdForm({
  autoFocus = false,
  placeholder,
}: {
  autoFocus?: boolean;
  placeholder?: string;
}) {
  const router = useRouter();
  const t = useT();
  const [value, setValue] = useState("");
  const [error, setError] = useState("");

  function submit() {
    const id = value.trim();
    if (!/^\d+$/.test(id)) {
      setError(t("Token id must be a number", "Token id 必须是数字"));
      return;
    }
    setError("");
    router.push(`/nft/${id}`);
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
          placeholder={placeholder ?? t("Token id, e.g. 30285", "Token id，例如 30285")}
          inputMode="numeric"
          spellCheck={false}
          autoComplete="off"
          autoFocus={autoFocus}
          className="h-[42px] flex-1 rounded-xl border border-accent-20 bg-background px-3.5 font-mono text-sm outline-none transition-colors placeholder:text-accent-40 focus:border-brand-40"
        />
        <button
          type="button"
          onClick={submit}
          disabled={!/^\d+$/.test(value.trim())}
          className="inline-flex h-[42px] items-center justify-center rounded-xl bg-brand-40 px-5 text-sm font-medium text-white transition-colors hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {t("Analyze", "分析")}
        </button>
      </div>
      {error && <p className="mt-1.5 text-xs text-red-50">{error}</p>}
    </div>
  );
}
