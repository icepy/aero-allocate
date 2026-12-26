'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { runLedger, type MonthOut, type NftOut } from '@/lib/ledger/engine'
import { getKey } from '@/lib/store'
import { NftCard } from '@/app/_components/nft-card'
import { TokenIdForm } from '../token-id-form'

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  )
}

function emptyMonth(): MonthOut {
  return {
    coarse: false,
    idlePower: '0',
    assignedAvg: '0',
    pools: [],
    totals: [],
    totalUsdc: 0,
  }
}

function emptyNft(tokenId: string): NftOut {
  return {
    tokenId,
    held: null,
    claimed: false,
    verified: false,
    suspect: false,
    contractTotalUnclaimed: [],
    unclaimed: [],
    yearTotals: [],
    months: {},
  }
}

export default function NftPage() {
  const params = useParams()
  const raw = params?.tokenId
  const tokenId = Array.isArray(raw) ? raw[0] ?? '' : raw ?? ''
  const validId = /^\d+$/.test(tokenId)

  const [key, setKey] = useState<string | null | undefined>(undefined)
  const [year, setYear] = useState<number | null>(null)
  const [nft, setNft] = useState<NftOut | null>(null)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState('')
  const [wasCancelled, setWasCancelled] = useState(false)
  const [lines, setLines] = useState<string[]>([])
  const bufRef = useRef<string[]>([])
  const rafRef = useRef<number | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    let stopped = false
    async function init() {
      if (!validId) {
        setError('Token id must be a number')
        setKey(null)
        setNft(null)
        setRunning(false)
        return
      }
      const stored = await getKey()
      if (stopped) return
      setKey(stored)
      setYear(new Date().getFullYear())
    }
    void init()
    return () => {
      stopped = true
    }
  }, [validId])

  useEffect(() => {
    if (!validId || !key || year == null) return
    const activeKey = key
    const activeYear = year
    const controller = new AbortController()
    abortRef.current = controller
    const signal = controller.signal
    setRunning(true)
    setError('')
    setWasCancelled(false)
    setNft(null)
    bufRef.current = []
    setLines([])

    const pushLine = (l: string) => {
      bufRef.current = [...bufRef.current, l].slice(-3)
      if (rafRef.current == null) {
        rafRef.current = requestAnimationFrame(() => {
          rafRef.current = null
          setLines(bufRef.current)
        })
      }
    }

    async function run() {
      try {
        const file = await runLedger({
          tokenIds: [tokenId],
          year: activeYear,
          key: activeKey,
          signal,
          onProgress: (event) => {
            if (signal.aborted) return
            pushLine(event.line)
          },
        })
        if (signal.aborted) return
        const found =
          file.nfts.find((item) => item.tokenId === tokenId) ??
          file.nfts[0] ??
          null
        setNft(found ?? emptyNft(tokenId))
      } catch (err) {
        if (signal.aborted || isAbortError(err)) return
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        if (!signal.aborted) setRunning(false)
      }
    }
    void run()

    return () => {
      controller.abort()
      if (rafRef.current != null) {
        cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }
      abortRef.current = null
    }
  }, [validId, tokenId, key, year])

  function handleCancel() {
    abortRef.current?.abort()
    abortRef.current = null
    if (rafRef.current != null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    bufRef.current = []
    setLines([])
    setRunning(false)
    setWasCancelled(true)
  }

  const monthKeys = nft ? Object.keys(nft.months).sort() : []
  const latestMonthKey = monthKeys[monthKeys.length - 1]
  const latestMonth = nft && latestMonthKey ? nft.months[latestMonthKey] : null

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
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            NFT #{tokenId || '—'}
          </h1>
          {year != null && (
            <p className="mt-1 text-xs text-accent-50">Year {year}</p>
          )}
        </div>

        <div className="mt-4 rounded-2xl bg-accent-5 p-4">
          <TokenIdForm placeholder="Paste another token id" />
        </div>

        {!validId && (
          <div className="mt-4 rounded-xl bg-red-50/10 px-3.5 py-2.5 text-xs text-red-50">
            Token id must be a number
          </div>
        )}

        {validId && key === undefined && (
          <div className="mt-4 text-xs text-accent-50">Checking key…</div>
        )}

        {validId && key === null && (
          <div className="mt-4 rounded-2xl border border-dashed border-accent-20 p-6 text-center">
            <p className="text-sm text-accent-50">先回首页设置 key</p>
            <Link
              href="/"
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-brand-40 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-brand-50"
            >
              Back to home
            </Link>
          </div>
        )}

        {validId && key && (
          <>
            {(running || lines.length > 0) && (
              <div className="mt-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-accent-50">
                    {running ? 'Analyzing…' : 'Progress'}
                  </span>
                  {running && (
                    <button
                      type="button"
                      onClick={handleCancel}
                      className="rounded-lg border border-accent-20 px-3 py-1 text-xs font-medium transition-colors hover:bg-accent-10"
                    >
                      Cancel
                    </button>
                  )}
                </div>
                <div className="mt-2 h-[54px] overflow-hidden rounded-lg bg-slate-50 px-3 py-2 font-mono text-[11px] leading-[18px] text-slate-500">
                  {lines.length === 0 ? (
                    <div>waiting…</div>
                  ) : (
                    lines.map((l, i) => (
                      <div key={`${i}-${l}`} className="truncate">
                        {l}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {wasCancelled && !running && (
              <div className="mt-4 rounded-xl bg-amber-50/10 px-3.5 py-2.5 text-xs text-amber-50">
                Cancelled
              </div>
            )}

            {error && (
              <div className="mt-4 break-all rounded-xl bg-red-50/10 px-3.5 py-2.5 text-xs text-red-50">
                {error}
              </div>
            )}

            {nft && (
              <div className="mt-4">
                <div className="mb-2 text-xs text-accent-50">
                  {latestMonth
                    ? `Latest month · ${latestMonthKey}`
                    : `No monthly data for #${tokenId} in ${year}`}
                </div>
                <NftCard
                  nft={nft}
                  month={latestMonth ?? emptyMonth()}
                  active
                  onSelect={() => {}}
                />
              </div>
            )}
          </>
        )}

        <p className="mt-6 text-xs text-accent-50">
          数字按自然年统计，跨年历史待补
        </p>
      </main>
    </div>
  )
}
