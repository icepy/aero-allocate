import { LEDGER_VERSION, type LedgerFile, type NftOut } from './engine'
import type { Discovery } from './discover'

export function compose(reports: NftOut[][], address: string, year: number, discovery: Discovery): LedgerFile {
  const nfts = reports.flat().map((n) => ({
    ...n,
    held: discovery.held.get(n.tokenId) ?? null,
  }))
  return {
    version: LEDGER_VERSION,
    address,
    year,
    generatedAt: new Date().toISOString(),
    coverage: [],
    nfts,
    yearAccruedUsdc: nfts.reduce((s, n) => s + Object.values(n.months).reduce((a, m) => a + m.totalUsdc, 0), 0),
  }
}
