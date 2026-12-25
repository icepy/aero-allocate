import { Suspense } from "react";
import { LedgerView } from "./ledger-view";

function YearFallback() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="mx-auto max-w-7xl px-4 pb-16 pt-4 sm:px-6">
        <div className="skeleton h-14 rounded-2xl" />
        <div className="mt-6 grid gap-4 lg:grid-cols-[1.1fr_.9fr]">
          <div className="skeleton h-56 rounded-2xl" />
          <div className="skeleton h-56 rounded-2xl" />
        </div>
        <div className="mt-6 grid gap-4 lg:grid-cols-[1.55fr_.85fr]">
          <div className="skeleton h-96 rounded-2xl" />
          <div className="skeleton h-96 rounded-2xl" />
        </div>
      </div>
    </div>
  );
}

export default function Page({
  params,
}: {
  params: Promise<{ year: string }>;
}) {
  return (
    <Suspense fallback={<YearFallback />}>
      <YearPage params={params} />
    </Suspense>
  );
}

async function YearPage({ params }: { params: Promise<{ year: string }> }) {
  const { year } = await params;
  return <LedgerView year={year} />;
}
