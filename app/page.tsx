"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getAddress } from "viem";
import {
  getAddress as getStoredAddress,
  getKey,
  listSnapshotVersions,
  listYears,
  putSnapshot,
  putYear,
  removeYear,
  resetAll,
  setAddress,
  setKey,
  type YearRecord,
} from "../lib/store";
import {
  CHAIN_KEYS,
  LEDGER_VERSION,
  openBaseChain,
  runLedger,
  type NftOut,
  type PortfolioMonth,
} from "../lib/ledger/engine";
import { discoverOwned } from "../lib/ledger/discover";
import { compose } from "../lib/ledger/compose";
import { Modal } from "./_components/modal";
import { VersionWarning } from "./_components/version-warning";
import { SupportModal } from "./support-modal";
import { fmtUsdc } from "../lib/format";

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const MIN_YEAR = 2026;

function isValidAddress(value: string): boolean {
  const trimmed = value.trim();
  if (!ADDRESS_RE.test(trimmed)) return false;
  try {
    getAddress(trimmed as `0x${string}`);
    return true;
  } catch {
    return false;
  }
}

function shortAddress(addr: string) {
  if (addr.length <= 12) return addr;
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

function keyTail(value: string) {
  return value.length <= 4 ? value : value.slice(-4);
}

function fmtDate(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().replace("T", " ").replace(/\.\d{3}Z$/, " UTC");
}

function isAbortError(err: unknown): boolean {
  if (typeof DOMException !== "undefined" && err instanceof DOMException) {
    return err.name === "AbortError";
  }
  return (
    typeof err === "object" &&
    err !== null &&
    (err as { name?: string }).name === "AbortError"
  );
}

function mergePortfolios(
  list: Record<string, PortfolioMonth>[],
  aeroPrice: number | null,
): Record<string, PortfolioMonth> {
  const acc = new Map<
    string,
    { totalUsdc: number; integral: bigint; windowSecs: number; fallback: boolean }
  >();
  for (const p of list) {
    for (const [label, m] of Object.entries(p)) {
      const cur = acc.get(label) ?? {
        totalUsdc: 0,
        integral: 0n,
        windowSecs: 0,
        fallback: false,
      };
      cur.totalUsdc += m.totalUsdc;
      cur.integral += BigInt(m.lockedAvg) * BigInt(m.windowSecs);
      cur.windowSecs = Math.max(cur.windowSecs, m.windowSecs);
      cur.fallback = cur.fallback || m.fallback;
      acc.set(label, cur);
    }
  }
  const out: Record<string, PortfolioMonth> = {};
  for (const [label, cur] of acc) {
    const lockedAvg =
      cur.windowSecs > 0 ? (cur.integral / BigInt(cur.windowSecs)).toString() : "0";
    const principalUsd = aeroPrice == null ? 0 : Number(lockedAvg) / 1e18 * aeroPrice;
    const apr =
      BigInt(lockedAvg) === 0n ||
      aeroPrice == null ||
      cur.windowSecs < 86400 ||
      principalUsd <= 0
        ? null
        : cur.totalUsdc / principalUsd * 365 / (cur.windowSecs / 86400) * 100;
    out[label] = {
      totalUsdc: cur.totalUsdc,
      lockedAvg,
      windowSecs: cur.windowSecs,
      apr,
      fallback: cur.fallback,
    };
  }
  return out;
}

function AeroMark({ className = "h-7 w-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 1080 1080" fill="none" className={className} aria-hidden="true">
      <path
        d="M427.018 400.009C558.043 268.984 717.368 215.875 782.88 281.388C789.491 287.998 794.893 295.564 799.129 303.96C724.323 266.209 583.643 321.026 465.839 438.83C348.035 556.634 293.217 697.315 330.968 772.121C322.573 767.884 315.007 762.482 308.397 755.871C242.884 690.359 295.993 531.034 427.018 400.009Z"
        fill="#8C9FFF"
      />
      <path
        d="M378.352 786.818C416.196 791.302 461.493 782.914 509.5 763.137C509.489 763.135 509.478 763.132 509.468 763.129C554.536 744.58 601.998 715.986 647.93 678.571C647.949 678.556 647.967 678.54 647.985 678.525C649.927 676.943 651.866 675.345 653.803 673.731C668.939 661.116 683.889 647.543 698.512 633.058C699.32 632.257 700.128 631.456 700.933 630.65C735.322 596.261 764.68 559.976 788.413 523.669C787.119 575.005 760.324 634.838 711.763 684.599L711.77 684.633C710.581 685.822 709.388 687.003 708.194 688.179C708.114 688.257 708.035 688.335 707.955 688.414C706.779 689.57 705.602 690.719 704.421 691.862C704.364 691.918 704.306 691.974 704.248 692.03C595.721 797.02 467.119 846.419 387.599 819.367L378.352 786.818Z"
        fill="#8C9FFF"
      />
      <path
        d="M353.682 326.682C484.707 195.657 644.032 142.548 709.544 208.061C716.155 214.671 721.557 222.237 725.794 230.633C650.987 192.881 510.307 247.699 392.503 365.503C274.699 483.307 219.881 623.988 257.632 698.794C249.237 694.557 241.671 689.155 235.061 682.544C169.548 617.032 222.657 457.707 353.682 326.682Z"
        fill="#154AFA"
      />
      <path
        d="M386.219 706.514C402.383 702.428 419.102 696.839 436.164 689.81C436.153 689.807 436.143 689.805 436.132 689.802C481.2 671.252 528.662 642.659 574.594 605.244C574.613 605.229 574.631 605.213 574.649 605.198C576.591 603.616 578.531 602.018 580.467 600.404C595.603 587.789 610.553 574.216 625.176 559.73C625.984 558.93 626.792 558.128 627.598 557.323C661.986 522.934 691.344 486.649 715.077 450.342C713.783 501.677 686.988 561.511 638.427 611.272L638.434 611.305C637.245 612.494 636.052 613.676 634.858 614.852C634.779 614.93 634.699 615.008 634.619 615.087C633.444 616.242 632.266 617.392 631.085 618.535C631.028 618.591 630.97 618.647 630.912 618.703C548.837 698.103 455.281 745.708 380.155 752.497L386.219 706.514Z"
        fill="#154AFA"
      />
      <path
        d="M498.536 473.336C629.561 342.311 788.886 289.202 854.398 354.715C861.009 361.326 866.411 368.892 870.648 377.287C795.842 339.536 655.161 394.353 537.357 512.157C419.553 629.961 364.735 770.642 402.487 845.448C394.091 841.212 386.525 835.809 379.915 829.199C314.402 763.686 367.511 604.361 498.536 473.336Z"
        fill="#FF1100"
      />
      <path
        d="M402.489 845.45C446.273 869.965 510.742 865.418 581.02 836.466C581.01 836.464 580.999 836.461 580.988 836.459C626.057 817.909 673.518 789.315 719.451 751.9C719.469 751.885 719.487 751.869 719.506 751.854C721.448 750.272 723.387 748.674 725.323 747.061C740.46 734.445 755.41 720.872 770.032 706.387C770.84 705.587 771.648 704.785 772.454 703.979C806.842 669.591 836.201 633.305 859.934 596.998C858.64 648.334 831.845 708.167 783.283 757.929L783.29 757.962C782.101 759.151 780.909 760.333 779.715 761.508C779.635 761.586 779.555 761.665 779.475 761.743C778.3 762.899 777.122 764.049 775.942 765.191C775.884 765.247 775.826 765.303 775.769 765.359C646.046 890.854 487.64 936.924 418.66 867.944C412.087 861.371 407.004 853.545 402.489 845.45Z"
        fill="#FF1100"
      />
    </svg>
  );
}

function ArrowIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden className={className}>
      <path
        d="M3 8h9M8.5 4.5 12 8l-3.5 3.5"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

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

function StatusBadge({ status }: { status: string }) {
  const cls =
    status === "ready"
      ? "bg-green-50/10 text-green-50"
      : status === "syncing"
        ? "bg-amber-50/10 text-amber-50"
        : status === "stale"
          ? "bg-slate-400/15 text-slate-400"
          : "bg-red-50/10 text-red-50";
  const label =
    status === "ready"
      ? "Synced"
      : status === "syncing"
        ? "Syncing"
        : status === "stale"
          ? "Interrupted"
          : "Failed";
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium ${cls}`}
    >
      {label}
    </span>
  );
}

export default function Page() {
  const router = useRouter();
  const abortRef = useRef<AbortController | null>(null);
  const syncingRef = useRef(false);
  const bufRef = useRef<string[]>([]);
  const rafRef = useRef<number | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [key, setKeyState] = useState<string | null>(null);
  const [keyModalOpen, setKeyModalOpen] = useState(false);
  const [keyDraft, setKeyDraft] = useState("");
  const [keyError, setKeyError] = useState("");
  const [address, setAddressState] = useState<string | null>(null);
  const [addressError, setAddressError] = useState(false);
  const [addressModalOpen, setAddressModalOpen] = useState(false);
  const [addressDraft, setAddressDraft] = useState("");
  const [year, setYear] = useState(MIN_YEAR);
  const [years, setYears] = useState<number[]>([MIN_YEAR]);
  const [yearRecords, setYearRecords] = useState<YearRecord[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [lines, setLines] = useState<string[]>([]);
  const [syncNotice, setSyncNotice] = useState("");
  const [syncError, setSyncError] = useState("");
  const [versionMismatch, setVersionMismatch] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const [storedKey, addressResult, records, versions] = await Promise.all([
        getKey(),
        getStoredAddress().then(
          (value) => ({ ok: true, value }),
          () => ({ ok: false, value: null }),
        ),
        listYears(),
        listSnapshotVersions(),
      ]);
      if (cancelled) return;
      setKeyState(storedKey);
      setAddressState(addressResult.value);
      setAddressError(!addressResult.ok);
      setYearRecords(records);
      setVersionMismatch(
        versions.some((item) => item.version !== LEDGER_VERSION),
      );
      const currentYear = new Date().getFullYear();
      const list: number[] = [];
      for (let y = currentYear; y >= MIN_YEAR; y--) list.push(y);
      setYears(list);
      setYear(currentYear);
      setLoaded(true);

      // A freshly opened page cannot have a live sync, so any "syncing"
      // record is left over from an interrupted run.
      const interrupted = records.filter((r) => r.status === "syncing");
      if (interrupted.length > 0) {
        try {
          for (const r of interrupted) {
            await putYear({ ...r, status: "stale" });
          }
          if (!cancelled) setYearRecords(await listYears());
        } catch {
          // ignore persistence failure; the record stays as-is
        }
      }

      bufRef.current = [];
      if (rafRef.current != null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      setLines([]);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSaveKey() {
    const trimmed = keyDraft.trim();
    if (!trimmed) return;
    try {
      await setKey(trimmed);
      setKeyState(trimmed);
      setKeyDraft("");
      setKeyError("");
      setKeyModalOpen(false);
    } catch (e) {
      setKeyError(e instanceof Error ? e.message : String(e));
    }
  }

  function handleOpenKeyModal() {
    setKeyDraft("");
    setKeyError("");
    setKeyModalOpen(true);
  }

  function handleOpenAddressModal() {
    setAddressDraft("");
    setAddressModalOpen(true);
  }

  async function handleConfirmAddress() {
    const addr = addressDraft.trim();
    if (!isValidAddress(addr)) return;
    await resetAll();
    await setAddress(addr);
    setAddressState(addr);
    setAddressError(false);
    setAddressDraft("");
    setAddressModalOpen(false);
    setYearRecords(await listYears());
  }

  async function handleInitialSync() {
    const addr = addressDraft.trim();
    if (!isValidAddress(addr)) return;
    await setAddress(addr);
    setAddressState(addr);
    setAddressError(false);
    setAddressDraft("");
    await handleSync(addr);
  }

  const pushLine = (l: string) => {
    bufRef.current = [...bufRef.current, l].slice(-3);
    if (rafRef.current == null) {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        setLines(bufRef.current);
      });
    }
  };

  async function handleSync(addressOverride?: string, yearOverride?: number) {
    if (syncingRef.current) return;
    const currentKey = key;
    const currentAddress = addressOverride ?? address;
    if (!currentKey || !currentAddress) return;

    const targetYear = yearOverride ?? year;
    syncingRef.current = true;
    setSyncing(true);
    setSyncError("");
    setSyncNotice("");
    bufRef.current = [];
    setLines([]);

    const onPageHide = () => {
      void putYear({ year: targetYear, status: "stale" }).catch(() => {});
    };
    window.addEventListener("pagehide", onPageHide);

    try {
      await putYear({ year: targetYear, status: "syncing" });
      setYearRecords(await listYears());

      const controller = new AbortController();
      abortRef.current = controller;
      const signal = controller.signal;

      const base = await openBaseChain(currentKey, { signal });
      const discovery = await discoverOwned(base, currentAddress, signal);
      if (!discovery.ids.length) throw new Error("no sAERO for this address");
      console.log('discovered ids', discovery.ids);

      const reports: NftOut[][] = [];
      const portfolios: Record<string, PortfolioMonth>[] = [];
      let aeroPrice: number | null = null;
      for (let i = 0; i < discovery.ids.length; i++) {
        if (signal.aborted) throw new DOMException('cancelled', 'AbortError');
        const tokenId = discovery.ids[i]!;
        const prefix = `[${i + 1}/${discovery.ids.length}] #${tokenId}`;
        const file = await runLedger({
          tokenIds: [tokenId],
          year: targetYear,
          key: currentKey,
          chainFilter: CHAIN_KEYS,
          signal,
          onProgress: (event) => {
            if (signal.aborted) return;
            pushLine(`${prefix} ${event.line}`);
          },
        });
        reports.push(file.nfts);
        portfolios.push(file.portfolio);
        if (aeroPrice == null) aeroPrice = file.aeroPrice;
      }

      const ledger = compose(
        reports,
        currentAddress,
        targetYear,
        discovery,
        mergePortfolios(portfolios, aeroPrice),
      );

      await putSnapshot({ year: targetYear, data: ledger });
      await putYear({
        year: targetYear,
        status: "ready",
        generatedAt: ledger.generatedAt,
        totalUsdc: ledger.yearAccruedUsdc,
      });
      setYearRecords(await listYears());
      router.push(`/ledger/${targetYear}`);
    } catch (err) {
      if (!isAbortError(err)) {
        setSyncError(err instanceof Error ? err.message : String(err));
      }
      try {
        await removeYear(targetYear);
        setYearRecords(await listYears());
      } catch {
        // ignore persistence failure while reporting the sync error
      }
      setSyncNotice("Sync interrupted. Record cleared — you can retry.");
    } finally {
      window.removeEventListener("pagehide", onPageHide);
      abortRef.current = null;
      syncingRef.current = false;
      setSyncing(false);
    }
  }

  function handleCancelSync() {
    abortRef.current?.abort();
    if (rafRef.current != null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    bufRef.current = [];
    setLines([]);
  }

  async function handleResetLocalData() {
    const ok = window.confirm(
      "Delete all local ledger data? You will need to sync again.",
    );
    if (!ok) return;
    await resetAll();
    setYearRecords(await listYears());
    setVersionMismatch(false);
  }

  async function handleRemoveYear(target: number) {
    const ok = window.confirm(`Delete the ${target} ledger?`);
    if (!ok) return;
    await removeYear(target);
    setYearRecords(await listYears());
  }

  if (!loaded) {
    return (
      <div className="min-h-screen bg-background text-foreground">
        <div className="mx-auto max-w-7xl px-4 pb-16 pt-6 sm:px-6">
          <div className="skeleton h-14 rounded-2xl" />
          <div className="mt-6 grid gap-4 lg:grid-cols-[1.1fr_.9fr]">
            <div className="skeleton h-72 rounded-2xl" />
            <div className="skeleton h-72 rounded-2xl" />
          </div>
          <div className="mt-6 grid gap-4 lg:grid-cols-[1.55fr_.85fr]">
            <div className="skeleton h-96 rounded-2xl" />
            <div className="skeleton h-96 rounded-2xl" />
          </div>
        </div>
      </div>
    );
  }

  const validAddress = isValidAddress(addressDraft);

  return (
    <div className="min-h-screen bg-background text-foreground">
      {versionMismatch && (
        <VersionWarning onReset={() => void handleResetLocalData()} />
      )}
      <header className="sticky top-0 z-40 border-b border-accent-10 bg-background/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Link href="/" className="flex items-center gap-2.5">
              <AeroMark className="h-7 w-7" />
              <span className="text-[15px] font-semibold tracking-tight">
                Aero Allocate
              </span>
            </Link>
            <span className="hidden text-xs text-accent-50 sm:inline">
              sAERO Allocation Ledger
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSupportOpen(true)}
              className="rounded-full bg-accent-5 px-3 py-1.5 text-xs font-medium transition-colors hover:bg-accent-10"
            >
              ♥ Support
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 pb-6 pt-6 sm:px-6">
        <section className="rise-in grid gap-4 lg:grid-cols-[1.1fr_.9fr]">
          <div className="rounded-2xl bg-accent-5 p-5 sm:p-6">
            <div className="flex items-center gap-2 text-xs text-accent-50">
              <span className="h-1.5 w-1.5 rounded-full bg-green-50" />
              On-chain data · Local compute · No wallet
            </div>
            <h1 className="mt-3 text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">
              See where your sAERO
              <br className="hidden sm:block" />
              votes went
            </h1>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-accent-50">
              Reconstruct your yearly sAERO allocation ledger from on-chain data.
            </p>
            <div className="mt-6 grid grid-cols-3 gap-3 border-t border-accent-10 pt-4">
              <div>
                <div className="text-[10px] font-medium uppercase tracking-wide text-accent-50">
                  Source
                </div>
                <div className="mt-0.5 text-sm font-semibold">On-chain</div>
              </div>
              <div>
                <div className="text-[10px] font-medium uppercase tracking-wide text-accent-50">
                  Basis
                </div>
                <div className="mt-0.5 text-sm font-semibold">Accumulator month</div>
              </div>
              <div>
                <div className="text-[10px] font-medium uppercase tracking-wide text-accent-50">
                  Privacy
                </div>
                <div className="mt-0.5 text-sm font-semibold">Local browser</div>
              </div>
            </div>
          </div>

          <div className="rounded-2xl bg-accent-5 p-5">
            <h2 className="text-sm font-semibold">What you&apos;ll see</h2>
            <ul className="mt-3 space-y-3 text-xs leading-relaxed text-accent-50">
              <li className="flex gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-40" />
                Pools and vote weights by month
              </li>
              <li className="flex gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-40" />
                Rewards earned, in tokens and USD
              </li>
              <li className="flex gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-40" />
                Idle voting power
              </li>
            </ul>
            <div className="mt-4 border-t border-accent-10 pt-3">
              <h3 className="text-xs font-semibold">How to read the numbers</h3>
              <p className="mt-1.5 text-[11px] leading-relaxed text-accent-50">
                Rewards are attributed to the accumulator month. USD values use current
                prices. Idle voting power is time-weighted.
              </p>
            </div>
          </div>
        </section>

        <section id="setup" className="mt-6">
          <div className="min-w-0 rounded-2xl bg-accent-5 p-5">
            <div className="space-y-5">
              <div>
                <label
                  htmlFor="alchemy-key"
                  className="text-sm font-semibold"
                >
                  Alchemy API key
                </label>
                {key ? (
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent-20 bg-background px-3.5 py-2.5">
                    <span className="font-mono text-sm">
                      key …{keyTail(key)}
                    </span>
                    <div className="flex items-center gap-3 text-xs">
                      <button
                        type="button"
                        onClick={handleOpenKeyModal}
                        className="text-brand-40 underline-offset-2 transition-colors hover:underline"
                      >
                        Change
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-2 flex flex-col gap-2.5 sm:flex-row">
                    <input
                      id="alchemy-key"
                      type="password"
                      value={keyDraft}
                      onChange={(e) => setKeyDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void handleSaveKey();
                      }}
                      placeholder="Paste your Alchemy API key"
                      spellCheck={false}
                      autoComplete="off"
                      className="flex-1 rounded-xl border border-accent-20 bg-background px-3.5 py-2.5 font-mono text-sm outline-none transition-colors placeholder:text-accent-40 focus:border-brand-40"
                    />
                    <button
                      type="button"
                      onClick={() => void handleSaveKey()}
                      disabled={!keyDraft.trim()}
                      className="inline-flex h-[42px] items-center justify-center rounded-xl bg-brand-40 px-5 text-sm font-medium text-white transition-colors hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Save
                    </button>
                  </div>
                )}
                {keyError && (
                  <p className="mt-1.5 text-xs text-red-50">{keyError}</p>
                )}
                <p className="mt-2 text-[11px] leading-relaxed text-accent-50">
                  Reads on-chain data. Stored only in this browser.
                  {!key && (
                    <>
                      {" "}
                      No key?{" "}
                      <a
                        href="https://www.alchemy.com"
                        target="_blank"
                        rel="noreferrer"
                        className="text-brand-40 underline-offset-2 hover:underline"
                      >
                        Sign up at alchemy.com
                      </a>
                    </>
                  )}
                </p>
              </div>

              <div
                className={`border-t border-accent-10 pt-5 ${
                  key ? "" : "pointer-events-none opacity-50"
                }`}
                aria-disabled={!key}
              >
                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-end">
                  <div className="min-w-0 flex-1">
                    <label
                      htmlFor="wallet-address"
                      className="text-sm font-semibold"
                    >
                      Address
                    </label>
                    <div className="mt-2">
                      {address ? (
                        <div className="flex items-center justify-between gap-2 rounded-xl border border-accent-20 bg-background px-3.5 py-2.5">
                          <span className="font-mono text-sm">
                            {shortAddress(address)}
                          </span>
                          <button
                            type="button"
                            onClick={handleOpenAddressModal}
                            disabled={!key}
                            className="text-xs text-brand-40 underline-offset-2 transition-colors hover:underline disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            Change address
                          </button>
                        </div>
                      ) : (
                        <input
                          id="wallet-address"
                          value={addressDraft}
                          onChange={(e) => setAddressDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && validAddress) {
                              void handleInitialSync();
                            }
                          }}
                          placeholder="0x wallet address"
                          spellCheck={false}
                          autoComplete="off"
                          disabled={!key}
                          className="h-[42px] w-full rounded-xl border border-accent-20 bg-background px-3.5 font-mono text-sm outline-none transition-colors placeholder:text-accent-40 focus:border-brand-40 disabled:cursor-not-allowed disabled:opacity-60"
                        />
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-end gap-2.5">
                    <div>
                      <label
                        htmlFor="sync-year"
                        className="text-sm font-semibold"
                      >
                        Year
                      </label>
                      <div className="relative mt-2">
                        <select
                          id="sync-year"
                          value={year}
                          onChange={(e) => setYear(Number(e.target.value))}
                          disabled={!key}
                          className="h-[42px] w-32 appearance-none rounded-xl border border-accent-20 bg-background pl-3.5 pr-9 text-sm font-medium tabular-nums outline-none transition-colors focus:border-brand-40 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {years.map((y) => (
                            <option key={y} value={y}>
                              {y}
                            </option>
                          ))}
                        </select>
                        <ChevronIcon className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-accent-50" />
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (address) void handleSync();
                        else void handleInitialSync();
                      }}
                      disabled={
                        !key ||
                        (!address && !validAddress) ||
                        addressError ||
                        syncing
                      }
                      className="inline-flex h-[42px] items-center justify-center gap-1.5 rounded-xl bg-brand-40 px-5 text-sm font-medium text-white transition-colors hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {syncing ? "Syncing…" : "Sync"}
                      {!syncing && <ArrowIcon className="h-4 w-4" />}
                    </button>
                    {syncing && (
                      <button
                        type="button"
                        onClick={handleCancelSync}
                        className="inline-flex h-[42px] items-center justify-center rounded-xl border border-accent-20 px-4 text-sm font-medium transition-colors hover:bg-accent-10"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </div>

                {syncing && (
                  <div className="mt-2 h-[70px] overflow-hidden rounded-lg bg-slate-50 px-3 py-2 font-mono text-[11px] leading-[18px] text-slate-500">
                    {lines.length === 0
                      ? <div>waiting…</div>
                      : lines.map((l, i) => <div key={`${i}-${l}`} className="truncate">{l}</div>)}
                  </div>
                )}

                {syncNotice && (
                  <div className="mt-3 rounded-xl bg-amber-50/10 px-3.5 py-2.5 text-xs text-amber-50">
                    {syncNotice}
                  </div>
                )}

                {syncError && (
                  <div className="mt-3 break-all rounded-xl bg-red-50/10 px-3.5 py-2.5 text-xs text-red-50">
                    {syncError}
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        <section className="mt-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold tracking-tight">
                Synced years
              </h2>
              <p className="mt-1 text-xs text-accent-50">
                Open a card to view the full ledger
              </p>
            </div>
            {yearRecords.length > 0 && (
              <span className="text-[10px] text-accent-50">
                {yearRecords.length}{" "}
                {yearRecords.length === 1 ? "record" : "records"}
              </span>
            )}
          </div>

          {yearRecords.length === 0 ? (
            <div className="mt-4 rounded-2xl border border-dashed border-accent-20 py-12 text-center text-sm text-accent-50">
              No sync records yet. Sync a year above to get started.
            </div>
          ) : (
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {yearRecords.map((entry) => (
                <div
                  key={entry.year}
                  className={`flex flex-col rounded-2xl bg-accent-5 p-5 ${
                    entry.status === "syncing" ? "animate-pulse text-slate-500" : ""
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-lg font-semibold tabular-nums">
                      {entry.year}
                    </span>
                    <StatusBadge status={entry.status} />
                  </div>
                  <div className="mt-3 text-[11px] font-medium uppercase tracking-wide text-accent-50">
                    Yearly Rewards
                  </div>
                  <div className="mt-1 text-3xl font-semibold tracking-tight tabular-nums text-brand-40">
                    {fmtUsdc(entry.totalUsdc)}
                  </div>
                  <div className="mt-4 grid grid-cols-2 gap-3 border-t border-accent-10 pt-3 text-[11px]">
                    <div>
                      <div className="text-accent-50">Address</div>
                      <div className="mt-0.5 font-mono">
                        {address ? shortAddress(address) : "—"}
                      </div>
                    </div>
                    <div>
                      <div className="text-accent-50">Status</div>
                      <div className="mt-0.5 font-semibold">{entry.status || "—"}</div>
                    </div>
                  </div>
                  <div className="mt-3 text-[10px] text-accent-50">
                    {entry.generatedAt
                      ? `Synced ${fmtDate(entry.generatedAt)}`
                      : "—"}
                  </div>
                  <div className="mt-4 flex items-center justify-between gap-2 border-t border-accent-10 pt-3">
                    {entry.status === "ready" ? (
                      <Link
                        href={`/ledger/${entry.year}`}
                        className="inline-flex items-center gap-1 text-xs font-medium text-brand-40 underline-offset-2 transition-colors hover:underline"
                      >
                        View details
                        <ArrowIcon className="h-3.5 w-3.5" />
                      </Link>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 cursor-default">
                        View details
                      </span>
                    )}
                    <div className="flex items-center gap-3">
                      {entry.status === "stale" && (
                        <button
                          type="button"
                          onClick={() => void handleSync(undefined, entry.year)}
                          disabled={syncing}
                          className="text-xs font-medium text-brand-40 underline-offset-2 transition-colors hover:underline disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Retry
                        </button>
                      )}
                      {(entry.status === "ready" || entry.status === "stale") && (
                        <button
                          type="button"
                          onClick={() => void handleRemoveYear(entry.year)}
                          className="text-xs text-accent-50 underline-offset-2 transition-colors hover:text-red-50 hover:underline"
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <footer className="mt-10 border-t border-accent-10 pt-5 text-[11px] text-accent-50">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              Aero Allocate · Data read on-chain from{" "}
              <a
                href="https://aero.xyz/"
                target="_blank"
                rel="noreferrer"
                className="text-brand-40 underline-offset-2 hover:underline"
              >
                Aero
              </a>
              &apos;s contracts. Open source —{" "}
              <a
                href="https://github.com/icepy/aero-allocate"
                target="_blank"
                rel="noreferrer"
                className="text-brand-40 underline-offset-2 hover:underline"
              >
                https://github.com/icepy/aero-allocate
              </a>
              .
            </span>
            <span>Built from public on-chain data · Unofficial tool</span>
          </div>
        </footer>
      </main>

      <Modal
        open={keyModalOpen}
        title="Replace API key"
        onClose={() => setKeyModalOpen(false)}
      >
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <input
            type="password"
            value={keyDraft}
            onChange={(e) => setKeyDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void handleSaveKey();
            }}
            placeholder="Paste your Alchemy API key"
            spellCheck={false}
            autoComplete="off"
            className="flex-1 rounded-xl border border-accent-20 bg-background px-3.5 py-2.5 font-mono text-sm outline-none transition-colors placeholder:text-accent-40 focus:border-brand-40"
          />
          <button
            type="button"
            onClick={() => void handleSaveKey()}
            disabled={!keyDraft.trim()}
            className="inline-flex h-[42px] items-center justify-center rounded-xl bg-brand-40 px-5 text-sm font-medium text-white transition-colors hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Confirm
          </button>
        </div>
        {keyError && (
          <p className="mt-1.5 text-xs text-red-50">{keyError}</p>
        )}
      </Modal>

      <Modal
        open={addressModalOpen}
        title="Change address"
        onClose={() => setAddressModalOpen(false)}
      >
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <input
            id="modal-wallet-address"
            value={addressDraft}
            onChange={(e) => setAddressDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && validAddress) {
                void handleConfirmAddress();
              }
            }}
            placeholder="0x wallet address"
            spellCheck={false}
            autoComplete="off"
            className="flex-1 rounded-xl border border-accent-20 bg-background px-3.5 py-2.5 font-mono text-sm outline-none transition-colors placeholder:text-accent-40 focus:border-brand-40"
          />
          <button
            type="button"
            onClick={() => void handleConfirmAddress()}
            disabled={!validAddress}
            className="inline-flex h-[42px] items-center justify-center rounded-xl bg-brand-40 px-5 text-sm font-medium text-white transition-colors hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Confirm
          </button>
        </div>
        <p className="mt-2.5 text-xs leading-relaxed text-accent-50">
          Changing the address deletes all synced data for the current address.
        </p>
      </Modal>
      <SupportModal
        open={supportOpen}
        onClose={() => setSupportOpen(false)}
      />
    </div>
  );
}
