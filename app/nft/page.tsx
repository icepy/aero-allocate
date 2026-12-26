import Link from "next/link";
import { TokenIdForm } from "./token-id-form";

export default function NftIndexPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-40 border-b border-accent-10 bg-background/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link
            href="/"
            className="rounded-full bg-accent-5 px-3 py-1.5 text-xs font-medium transition-colors hover:bg-accent-10"
          >
            ← Back
          </Link>
          <span className="text-[15px] font-semibold tracking-tight">
            Aero Allocate
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 pb-16 pt-6 sm:px-6">
        <h1 className="text-2xl font-semibold tracking-tight">
          Analyze a token id
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-accent-50">
          Enter an sAERO token id to view its single-NFT allocation report for the
          current year. Nothing is saved to your local ledger.
        </p>
        <div className="mt-6 rounded-2xl bg-accent-5 p-5">
          <TokenIdForm autoFocus />
        </div>
        <p className="mt-6 text-xs text-accent-50">
          数字按自然年统计，跨年历史待补
        </p>
      </main>
    </div>
  );
}
