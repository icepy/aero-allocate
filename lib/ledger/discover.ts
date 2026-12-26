import { decodeFunctionResult, encodeFunctionData, getAddress, parseAbi } from 'viem'
import { VOTING_ESCROW, type Chain } from './engine'

const abi = parseAbi([
  'function balanceOf(address) view returns (uint256)',
  'function tokenOfOwnerByIndex(address,uint256) view returns (uint256)',
  'function ownerOf(uint256) view returns (address)',
])

export interface Discovery {
  ids: string[]
  held: Map<string, boolean>
}

async function read(base: Chain, functionName: string, args: any[]): Promise<any> {
  const data = encodeFunctionData({ abi, functionName: functionName as any, args } as any)
  try {
    const result = await base.raw('eth_call', [{ to: VOTING_ESCROW, data }, base.block])
    return decodeFunctionResult({ abi, functionName: functionName as any, data: result } as any)
  } catch {
    return null
  }
}

export async function discoverOwned(base: Chain, rawAddress: string, signal?: AbortSignal): Promise<Discovery> {
  const address = getAddress(rawAddress)
  const bal = await read(base, 'balanceOf', [address])
  const n = Number(bal ?? 0n)
  const ids: string[] = []
  const held = new Map<string, boolean>()
  for (let i = 0; i < n; i++) {
    if (signal?.aborted) throw new DOMException('cancelled', 'AbortError')
    const id = await read(base, 'tokenOfOwnerByIndex', [address, BigInt(i)])
    if (id == null) continue
    const s = id.toString()
    ids.push(s)
    held.set(s, true)
  }
  return { ids, held }
}
