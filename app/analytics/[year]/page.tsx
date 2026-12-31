import { Suspense } from "react";
import { AnalyticsView } from "./analytics-view";

function AnalyticsFallback() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="mx-auto max-w-7xl px-4 pb-16 pt-4 sm:px-6">
        <div className="skeleton h-14 rounded-2xl" />
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="skeleton h-28 rounded-2xl" />
          <div className="skeleton h-28 rounded-2xl" />
          <div className="skeleton h-28 rounded-2xl" />
          <div className="skeleton h-28 rounded-2xl" />
        </div>
        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          <div className="skeleton h-64 rounded-2xl" />
          <div className="skeleton h-64 rounded-2xl" />
        </div>
      </div>
    </div>
  );
}

export default function Page({
  params,
  searchParams,
}: {
  params: Promise<{ year: string }>;
  searchParams: Promise<{ tokenId?: string }>;
}) {
  return (
    <Suspense fallback={<AnalyticsFallback />}>
      <AnalyticsPage params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function AnalyticsPage({
  params,
  searchParams,
}: {
  params: Promise<{ year: string }>;
  searchParams: Promise<{ tokenId?: string }>;
}) {
  const { year } = await params;
  const { tokenId } = await searchParams;
  return <AnalyticsView year={year} initialTokenId={tokenId} />;
}
