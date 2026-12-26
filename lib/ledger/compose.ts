import type { LedgerFile, NftOut } from './engine'
import type { Discovery } from './discover'

export function compose(reports: NftOut[][], address: string, year: number, discovery: Discovery): LedgerFile {
  const nfts = reports.flat().map((n) => ({
    ...n,
    held: discovery.held.get(n.tokenId) ?? null,
  }))
  return {
    address,
    year,
    generatedAt: new Date().toISOString(),
    nfts,
    yearTotalUsdc: nfts.reduce((s, n) => s + Object.values(n.months).reduce((a, m) => a + m.totalUsdc, 0), 0),
  }
}
