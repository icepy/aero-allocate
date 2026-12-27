export type TokenAmount = {
  chain?: string;
  token: string;
  symbol: string;
  amount: string;
  decimals?: number | null;
  price?: number | null;
  priceTs?: number;
  usdc?: number | null;
};

export function fmtUsdc(value: number | null | undefined) {
  if (value == null) return "—";
  if (!Number.isFinite(value)) return "$0";
  if (value > 0 && value < 0.01) return "<$0.01";
  return `$${value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function mergeBySymbol(rows: TokenAmount[]) {
  const map = new Map<
    string,
    { symbol: string; amount: number; usdc: number | null; chains: string[] }
  >();
  for (const r of rows) {
    const cur = map.get(r.symbol) ?? {
      symbol: r.symbol,
      amount: 0,
      usdc: null,
      chains: [],
    };
    cur.amount += Number(r.amount);
    if (r.usdc != null) cur.usdc = (cur.usdc ?? 0) + r.usdc;
    if (r.chain && !cur.chains.includes(r.chain)) cur.chains.push(r.chain);
    map.set(r.symbol, cur);
  }
  return [...map.values()]
    .map((r) => ({
      ...r,
      amount: r.amount.toFixed(6).replace(/\.?0+$/, "") || "0",
    }))
    .sort((a, b) => (b.usdc ?? -1) - (a.usdc ?? -1));
}
