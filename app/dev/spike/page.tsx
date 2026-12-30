// app/dev/spike/page.tsx (v2 - fixed)
"use client";

import { useEffect, useRef, useState } from "react";
import {
  createPublicClient,
  decodeFunctionResult,
  encodeFunctionData,
  formatUnits,
  http,
  isAddress,
  type Abi,
  type AbiFunction,
  type Address,
  type Hex,
} from "viem";
import { base } from "viem/chains";
import { getKey } from "../../../lib/store";
import erc20Abi from "../../../lib/abis/erc20.json";
import gaugeAbi from "../../../lib/abis/gauge.json";
import leafVoterAbi from "../../../lib/abis/leafVoter.json";
import voterAbi from "../../../lib/abis/voter.json";
import votingEscrowAbi from "../../../lib/abis/votingEscrow.json";

type Target = {
  label: string;
  addr: Address;
};

type AbiEntry = {
  abi: Abi;
  src: string;
};

type CallJob = {
  fn: AbiFunction;
  args: readonly unknown[];
};

const LOCAL_ABIS: Record<string, AbiEntry> = {
  AERO: { abi: erc20Abi as unknown as Abi, src: "lib/abis/erc20.json" },
  VotingEscrow: { abi: votingEscrowAbi as unknown as Abi, src: "lib/abis/votingEscrow.json" },
  Voter_49d7: { abi: voterAbi as unknown as Abi, src: "lib/abis/voter.json" },
  Leaf_3824: { abi: leafVoterAbi as unknown as Abi, src: "lib/abis/leafVoter.json" },
  Gauge: { abi: gaugeAbi as unknown as Abi, src: "lib/abis/gauge.json" },
};

const KNOWN: Target[] = [
  { label: "AERO", addr: "0x3f5bF3EdAc59d650D8fDf9657a71F2f904A3a4Ee" as Address },
  { label: "VotingEscrow", addr: "0xBF7977E1521e9a3032bf7243Ee4712f311f13915" as Address },
  { label: "Voter_49d7", addr: "0x49d7d4f17Ec56Ef8fA04E464AF5D1A4942CC31e6" as Address },
  { label: "Leaf_3824", addr: "0x382409fad8503FbCdbB27A4211551fa03e884078" as Address },
];

type Row = {
  label: string;
  to: Address;
  fn: string;
  args: string;
  ok: boolean;
  ms: number;
  out: string;
  raw?: Hex;
  val?: unknown;
};

const isRead = (x: any): x is AbiFunction =>
  x?.type === "function" && (x.stateMutability === "view" || x.stateMutability === "pure");

const sigOf = (fn: AbiFunction) => `${fn.name}(${fn.inputs.map((i) => i.type).join(",")})`;

const j = (v: unknown) =>
  JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x));

function fmt(v: unknown): string {
  if (typeof v === "bigint") {
    return v > 10n ** 12n ? `${v}  (÷1e18 = ${formatUnits(v, 18)})` : v.toString();
  }
  if (Array.isArray(v)) return `[${v.map(fmt).join(", ")}]`;
  if (v && typeof v === "object") return j(v);
  return String(v);
}

/** 把 Key（含 URL 编码态）和完整 URL 从所有输出里抹掉 */
const clean = (s: string, key: string) => {
  const encodedKey = encodeURIComponent(key);
  let out = s.split(key).join("***KEY***");
  if (encodedKey && encodedKey !== key) {
    out = out.split(encodedKey).join("***KEY***");
  }
  return out.replace(/https?:\/\/\S+/g, "<url>").slice(0, 420);
};

function anySignal(signals: AbortSignal[]): AbortSignal {
  const c = new AbortController();
  for (const s of signals) {
    if (s.aborted) {
      c.abort(s.reason);
      break;
    }
    s.addEventListener("abort", () => c.abort(s.reason), { once: true });
  }
  return c.signal;
}

async function runPool<T, R>(items: T[], limit: number, w: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await w(items[k]);
      }
    }),
  );
  return out;
}

function toPlain(v: unknown): unknown {
  if (typeof v === "bigint") return v.toString();
  if (Array.isArray(v)) return v.map(toPlain);
  if (v && typeof v === "object") {
    return Object.fromEntries(
      Object.entries(v as Record<string, unknown>).map(([k, val]) => [k, toPlain(val)]),
    );
  }
  return v;
}

function logDecodedRows(blockNumber: bigint, rows: Row[]) {
  const okRows = rows.filter((r) => r.ok);
  const byLabel = new Map<string, Row[]>();
  for (const r of okRows) {
    const list = byLabel.get(r.label) ?? [];
    list.push(r);
    byLabel.set(r.label, list);
  }

  const summary: Record<string, Array<{ fn: string; args: string; decoded: unknown; formatted: string }>> = {};
  console.group(`[spike] decoded results (block ${blockNumber}, ok ${okRows.length}/${rows.length})`);
  for (const [label, list] of byLabel) {
    summary[label] = list.map((r) => ({
      fn: r.fn,
      args: r.args,
      decoded: toPlain(r.val),
      formatted: r.out,
    }));
    console.groupCollapsed(`[spike] ${label} (${list.length})`);
    for (const r of list) {
      console.log(`${r.fn} ${r.args} =>`, r.val, `| ${r.out}`);
    }
    console.groupEnd();
  }
  console.log("[spike] decoded summary (JSON-safe):", summary);
  console.groupEnd();
}

function parseManualAbi(abiText: string, key: string, say: (s: string) => void): Abi | null {
  if (!abiText.trim()) return null;
  try {
    const parsed = JSON.parse(abiText);
    const manual = Array.isArray(parsed) ? (parsed as Abi) : ((parsed?.abi as Abi) ?? null);
    if (!manual) say("✗ 手贴 ABI 里没找到数组或 .abi 字段");
    return manual;
  } catch (e) {
    say("✗ 手贴 ABI JSON 解析失败: " + clean(String((e as Error).message), key));
    return null;
  }
}

function resolveTargetAbis(
  targets: Target[],
  manual: Abi | null,
  say: (s: string) => void,
): Map<string, AbiEntry> {
  const abis = new Map<string, AbiEntry>();
  for (const t of targets) {
    if (manual && (t.label === "Pool" || t.label === "Gauge")) {
      abis.set(t.label, { abi: manual, src: "manual" });
      say(`   ${t.label}: 用手贴 ABI（${manual.length} 项）`);
      continue;
    }
    const local = LOCAL_ABIS[t.label];
    if (local) {
      abis.set(t.label, local);
      say(`   ${t.label}: ${local.abi.filter(isRead).length} 个只读函数 ← ${local.src}`);
    } else {
      say(`   ${t.label}: ✗ 本地 lib/abis 未配置对应 ABI（可手贴 ABI，仅对 Pool/Gauge 生效）`);
    }
  }
  return abis;
}

function buildRound1Jobs(abi: Abi, targetAddr: Address, wallet: string): CallJob[] {
  const jobs: CallJob[] = [];
  for (const fn of abi.filter(isRead)) {
    if (fn.inputs.length === 0) {
      jobs.push({ fn, args: [] });
    } else if (fn.inputs.length === 1 && fn.inputs[0].type === "address") {
      for (const a of Array.from(new Set([wallet, targetAddr]))) {
        jobs.push({ fn, args: [a] });
      }
    } else if (fn.name === "tokenOfOwnerByIndex" && fn.inputs.length === 2) {
      for (let i = 0; i < 4; i++) jobs.push({ fn, args: [wallet, BigInt(i)] });
    }
  }
  return jobs;
}

function buildRound2Jobs(abi: Abi, ids: bigint[]): CallJob[] {
  return abi
    .filter(isRead)
    .filter((f) => f.inputs.length === 1 && f.inputs[0].type === "uint256")
    .flatMap((fn) => ids.map((id) => ({ fn, args: [id] as readonly unknown[] })));
}

export default function SpikePage() {
  const [apiKey, setApiKey] = useState("");
  const [wallet, setWallet] = useState("");
  const [pair, setPair] = useState("");
  const [gauge, setGauge] = useState(""); // 可选
  const [abiText, setAbiText] = useState(""); // 可选：从 Basescan 复制 ABI 贴进来（只作用于 Pool/Gauge）
  const [running, setRunning] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let active = true;
    void getKey().then((stored) => {
      if (active && stored) setApiKey(stored);
    });
    return () => {
      active = false;
    };
  }, []);

  const say = (s: string) => setLog((p) => [...p, s]);

  async function run() {
    setRows([]);
    setLog([]);
    const key = apiKey.trim() || (await getKey()) || "";
    if (!key) return say("✗ 缺 Alchemy Key（本地存储未找到，请先保存或手动填入）");
    if (!isAddress(wallet)) return say("✗ 钱包地址不合法");
    if (!isAddress(pair)) return say("✗ 池子地址不合法");

    setRunning(true);
    const ac = new AbortController();
    abortRef.current = ac;
    const timer = setTimeout(() => ac.abort(new Error("timeout 60s")), 60_000);

    const client = createPublicClient({
      chain: base,
      transport: http(`https://base-mainnet.g.alchemy.com/v2/${key}`, {
        timeout: 8_000,
        retryCount: 0,
        fetchFn: (input, init) =>
          fetch(input, {
            ...init,
            signal: init?.signal ? anySignal([ac.signal, init.signal]) : ac.signal,
          }),
      }),
    });

    const targets: Target[] = [
      ...KNOWN,
      { label: "Pool", addr: pair as Address },
      ...(isAddress(gauge) ? [{ label: "Gauge", addr: gauge as Address }] : []),
    ];

    const manual = parseManualAbi(abiText, key, say);

    let blockTag: Hex | "latest" = "latest";
    let calls = 0;
    const MAX = 220;

    const call = async (t: Target, fn: AbiFunction, args: readonly unknown[]): Promise<Row> => {
      const rowBase: Row = {
        label: t.label,
        to: t.addr,
        fn: sigOf(fn),
        args: j(args),
        ok: false,
        ms: 0,
        out: "",
      };
      if (++calls > MAX) return { ...rowBase, out: "已到 MAX 上限，未调用" };
      const t0 = performance.now();
      try {
        const data = encodeFunctionData({
          abi: [fn] as Abi,
          functionName: fn.name,
          args: args as never,
        });
        const raw = (await client.request(
          { method: "eth_call", params: [{ to: t.addr, data }, blockTag] },
          { retryCount: 0 },
        )) as Hex;
        const ms = Math.round(performance.now() - t0);
        if (!raw || raw === "0x") {
          return { ...rowBase, ms, raw, out: "空返回 0x（地址上没有这个函数/走 fallback）" };
        }
        try {
          const val = decodeFunctionResult({ abi: [fn] as Abi, functionName: fn.name, data: raw });
          return { ...rowBase, ok: true, ms, raw, val, out: fmt(val) };
        } catch (e) {
          return { ...rowBase, ms, raw, out: "解码失败: " + clean(String((e as Error).message), key) };
        }
      } catch (e: any) {
        const ms = Math.round(performance.now() - t0);
        const parts = [
          e?.shortMessage,
          e?.details,
          e?.data && `data=${e.data}`,
          e?.cause?.data && `causeData=${e.cause.data}`,
          e?.message,
        ];
        return { ...rowBase, ms, out: clean(parts.filter(Boolean).join(" | "), key) };
      }
    };

    try {
      say("1) 链校验 / 固定区块…");
      const [cid, bn] = await Promise.all([client.getChainId(), client.getBlockNumber()]);
      if (cid !== 8453) throw new Error(`chainId=${cid} != 8453`);
      blockTag = `0x${bn.toString(16)}` as Hex;
      say(`   ✓ 8453, block ${bn}（本页所有 eth_call 固定在此块）`);

      say("2) eth_getCode…");
      for (const t of targets) {
        const code = await client.getCode({ address: t.addr, blockNumber: bn });
        say(
          `   ${t.label} ${t.addr.slice(0, 8)}… → ${
            code && code !== "0x" ? (code.length - 2) / 2 + " bytes" : "⚠ 无代码"
          }`,
        );
      }

      say("3) 加载本地 ABI（lib/abis）…");
      const abis = resolveTargetAbis(targets, manual, say);

      const all: Row[] = [];
      const tokenIds: bigint[] = [];

      // 第一轮：0 参、单 address 参；VotingEscrow 额外枚举 tokenOfOwnerByIndex(wallet, 0..3)
      for (const t of targets) {
        const got = abis.get(t.label);
        if (!got) continue;
        const jobs = buildRound1Jobs(got.abi, t.addr, wallet);
        say(`   ${t.label}: 第一轮 ${jobs.length} 个调用`);
        const rs = await runPool(jobs, 3, ({ fn, args }) => call(t, fn, args));
        all.push(...rs);
        for (const r of rs) {
          if (r.ok && r.fn.startsWith("tokenOfOwnerByIndex") && typeof r.val === "bigint") {
            tokenIds.push(r.val);
          }
        }
      }

      // 第二轮：用枚举到的 tokenId 调 VotingEscrow 的所有单 uint256 只读函数
      const ve = abis.get("VotingEscrow");
      const veTarget = KNOWN.find((k) => k.label === "VotingEscrow");
      if (tokenIds.length && ve && veTarget) {
        const ids = Array.from(new Set(tokenIds.map(String)))
          .slice(0, 2)
          .map((s) => BigInt(s));
        say(`4) 枚举到 tokenId [${ids.join(", ")}]，补查单 uint256 只读函数…`);
        const jobs = buildRound2Jobs(ve.abi, ids);
        say(`   VotingEscrow: 第二轮 ${jobs.length} 个调用`);
        all.push(...(await runPool(jobs, 3, ({ fn, args }) => call(veTarget, fn, args))));
      }

      logDecodedRows(bn, all);
      setRows(all);
      say(`完成：${all.length} 行（成功 ${all.filter((r) => r.ok).length}），eth_call 计数 ${calls} / 上限 ${MAX}`);
    } catch (e: any) {
      say("✗ " + clean(String(e?.shortMessage ?? e?.message ?? e), key));
    } finally {
      clearTimeout(timer);
      abortRef.current = null;
      setRunning(false);
    }
  }

  return (
    <main style={{ maxWidth: 1180, margin: "32px auto", padding: "0 16px", fontFamily: "ui-monospace, monospace" }}>
      <h1 style={{ fontSize: 20 }}>/dev/spike v2 — Aero 只读链路验证</h1>
      <p style={{ color: "#a00", fontSize: 13 }}>
        隔离页：无写入调用、Key 默认读取本地存储（IndexedDB）、ABI 统一使用 lib/abis，所有报错输出已脱敏。
      </p>
      <div style={{ display: "grid", gap: 8, margin: "16px 0" }}>
        <input
          type="password"
          autoComplete="off"
          placeholder="Alchemy API Key（自动读取本地存储，可手动覆盖）"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          style={{ padding: 8 }}
        />
        <input
          placeholder="测试钱包地址 0x…"
          value={wallet}
          onChange={(e) => setWallet(e.target.value)}
          style={{ padding: 8 }}
        />
        <input
          placeholder="池子地址 0x…（上一个 0xeC3c37… 就是池子）"
          value={pair}
          onChange={(e) => setPair(e.target.value)}
          style={{ padding: 8 }}
        />
        <input
          placeholder="Gauge 地址 0x…（可选，先留空让程序自己找）"
          value={gauge}
          onChange={(e) => setGauge(e.target.value)}
          style={{ padding: 8 }}
        />
        <textarea
          placeholder="可选：从 Basescan 复制的 ABI JSON（只用于 Pool / Gauge）"
          value={abiText}
          onChange={(e) => setAbiText(e.target.value)}
          rows={3}
          style={{ padding: 8 }}
        />
        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={run} disabled={running} style={{ padding: "8px 16px" }}>
            {running ? "Running…" : "Run Spike"}
          </button>
          <button onClick={() => abortRef.current?.abort(new Error("user abort"))} disabled={!running}>
            Abort
          </button>
        </div>
      </div>

      {log.length > 0 && (
        <pre style={{ background: "#111", color: "#ddd", padding: 12, overflowX: "auto", fontSize: 12 }}>
          {log.join("\n")}
        </pre>
      )}

      {rows.length > 0 && (
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
          <thead>
            <tr>
              {["label", "to", "fn", "args", "ok", "ms", "out"].map((h) => (
                <th key={h} style={{ textAlign: "left", borderBottom: "1px solid #ccc", padding: 4 }}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} style={{ verticalAlign: "top" }}>
                <td style={{ padding: 4 }}>{r.label}</td>
                <td style={{ padding: 4 }}>
                  <code>{r.to.slice(0, 8)}…</code>
                </td>
                <td style={{ padding: 4 }}>{r.fn}</td>
                <td style={{ padding: 4 }}>{r.args}</td>
                <td style={{ padding: 4, color: r.ok ? "green" : "crimson" }}>{r.ok ? "✓" : "✗"}</td>
                <td style={{ padding: 4 }}>{r.ms}</td>
                <td style={{ padding: 4, wordBreak: "break-all" }}>
                  {r.out}
                  {r.raw && (
                    <div style={{ color: "#888" }}>
                      raw: {r.raw.slice(0, 138)}
                      {r.raw.length > 138 ? "…" : ""}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}