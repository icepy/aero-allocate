import { Suspense } from "react";
import { notFound } from "next/navigation";
import { NftReportView } from "./nft-report-view";

const MIN_YEAR = 2026;

function NftFallback() {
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
      </div>
    </div>
  );
}

export default function Page({
  params,
  searchParams,
}: {
  params: Promise<{ tokenId: string }>;
  searchParams: Promise<{ year?: string }>;
}) {
  return (
    <Suspense fallback={<NftFallback />}>
      <NftDetailPage params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function NftDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ tokenId: string }>;
  searchParams: Promise<{ year?: string }>;
}) {
  const { tokenId } = await params;
  if (!/^\d+$/.test(tokenId)) notFound();

  const { year: rawYear } = await searchParams;
  const parsed = rawYear ? Number(rawYear) : NaN;
  const initialYear =
    Number.isInteger(parsed) && parsed >= MIN_YEAR ? parsed : undefined;

  return <NftReportView tokenId={tokenId} initialYear={initialYear} />;
}
