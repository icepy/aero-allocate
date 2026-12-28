"use client";

import { useEffect, useMemo, useState } from "react";
import { encodeQr } from "../lib/qr";

const DONATE_ADDRESS = "0x3615B0154e13C8Abe1e458E84A79Af890B434036";
const USDC_BASE = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const BASE_CHAIN_ID = "0x2105";
const PRESETS = [1, 5, 10];

type Eip1193Provider = {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
};

function getProvider(): Eip1193Provider | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { ethereum?: Eip1193Provider };
  return w.ethereum ?? null;
}

function encodeTransfer(to: string, amount: bigint): string {
  const selector = "a9059cbb";
  const addr = to.toLowerCase().replace(/^0x/, "").padStart(64, "0");
  const value = amount.toString(16).padStart(64, "0");
  return `0x${selector}${addr}${value}`;
}

function parseUsdcAmount(input: string): bigint | null {
  const trimmed = input.trim();
  if (!/^\d+(\.\d{0,6})?$/.test(trimmed)) return null;
  const [whole, frac = ""] = trimmed.split(".");
  const padded = (frac + "000000").slice(0, 6);
  return BigInt(whole) * 1_000_000n + BigInt(padded);
}

function QrCode({ value, className = "" }: { value: string; className?: string }) {
  const modules = useMemo(() => {
    try {
      return encodeQr(value);
    } catch {
      return null;
    }
  }, [value]);
  if (!modules) return null;
  const size = modules.length;
  const quiet = 2;
  const total = size + quiet * 2;
  const rects: { x: number; y: number }[] = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r][c]) rects.push({ x: c + quiet, y: r + quiet });
    }
  }
  return (
    <svg
      viewBox={`0 0 ${total} ${total}`}
      className={className}
      shapeRendering="crispEdges"
      role="img"
      aria-label="QR code"
    >
      <rect width={total} height={total} fill="#ffffff" />
      {rects.map((p) => (
        <rect
          key={`${p.x}-${p.y}`}
          x={p.x}
          y={p.y}
          width={1}
          height={1}
          fill="#090e1f"
        />
      ))}
    </svg>
  );
}

export function SupportModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [amount, setAmount] = useState("1");
  const [copied, setCopied] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open) {
      setError("");
      setSending(false);
    }
  }, [open]);

  if (!open) return null;

  const units = parseUsdcAmount(amount);
  const valid = units !== null && units > 0n;

  async function handleSend() {
    if (!valid || units === null || sending) return;
    const provider = getProvider();
    if (!provider) {
      setError("No browser wallet detected. Send to the address below or scan the QR code.");
      return;
    }
    setSending(true);
    setError("");
    try {
      const accounts = (await provider.request({
        method: "eth_requestAccounts",
      })) as string[] | undefined;
      const from = accounts?.[0];
      if (!from) throw new Error("No wallet account found");
      const chainId = (await provider.request({
        method: "eth_chainId",
      })) as string;
      if (chainId.toLowerCase() !== BASE_CHAIN_ID) {
        await provider.request({
          method: "wallet_switchEthereumChain",
          params: [{ chainId: BASE_CHAIN_ID }],
        });
      }
      await provider.request({
        method: "eth_sendTransaction",
        params: [
          {
            from,
            to: USDC_BASE,
            data: encodeTransfer(DONATE_ADDRESS, units),
            value: "0x0",
          },
        ],
      });
      onClose();
    } catch (err) {
      const e = err as { code?: number; message?: string };
      if (e?.code === 4001) {
        setError("Transaction cancelled.");
      } else {
        setError(e?.message ?? "Failed to send. Please try again.");
      }
    } finally {
      setSending(false);
    }
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(DONATE_ADDRESS);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Support Aero Allocate"
    >
      <div
        className="w-full max-w-md rounded-2xl border border-accent-10 bg-background p-5 shadow-2xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold tracking-tight">
              Support Aero Allocate
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-accent-50">
              All tools here are free. If they helped you, you can buy me a coffee on Base — sent directly to my wallet.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="shrink-0 rounded-lg px-2 py-1 text-lg leading-none text-accent-50 transition-colors hover:bg-accent-10 hover:text-foreground"
          >
            ×
          </button>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2">
          {PRESETS.map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setAmount(String(value))}
              className={`rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors ${
                amount === String(value)
                  ? "border-brand-40 bg-brand-10 text-brand-40"
                  : "border-accent-20 bg-accent-5 text-foreground hover:border-accent-30"
              }`}
            >
              ${value}
            </button>
          ))}
        </div>

        <div className="mt-3 flex gap-2">
          <div className="relative flex-1">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-accent-50">
              $
            </span>
            <input
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleSend();
              }}
              inputMode="decimal"
              spellCheck={false}
              autoComplete="off"
              className="w-full rounded-xl border border-accent-20 bg-background py-2.5 pl-7 pr-3 text-sm tabular-nums outline-none transition-colors focus:border-brand-40"
            />
          </div>
          <button
            type="button"
            onClick={() => void handleSend()}
            disabled={!valid || sending}
            className="inline-flex h-[42px] items-center justify-center rounded-xl bg-brand-40 px-5 text-sm font-medium text-white transition-colors hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {sending ? "Sending…" : "Send"}
          </button>
        </div>
        <p className="mt-2 text-[11px] leading-relaxed text-accent-50">
          Your wallet will open to confirm. Gas costs less than a cent.
        </p>

        {error && (
          <div className="mt-3 rounded-xl bg-red-50/10 px-3 py-2 text-xs text-red-50">
            {error}
          </div>
        )}

        <div className="mt-5 border-t border-accent-10 pt-4">
          <p className="text-[11px] text-accent-50">
            Or send from any wallet on Base:
          </p>
          <div className="mt-2 flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate rounded-xl border border-accent-20 bg-accent-5 px-3 py-2 font-mono text-[11px] text-foreground">
              {DONATE_ADDRESS}
            </span>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="shrink-0 rounded-xl border border-accent-20 px-3 py-2 text-xs font-medium text-foreground transition-colors hover:border-accent-30"
            >
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <div className="mt-4 flex flex-col items-center">
            <QrCode value={DONATE_ADDRESS} className="h-40 w-40 rounded-xl" />
            <p className="mt-2 text-[11px] text-accent-50">Scan with a mobile wallet</p>
          </div>
        </div>
      </div>
    </div>
  );
}
