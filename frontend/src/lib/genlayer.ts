import { createAccount, createClient } from 'genlayer-js';
import { studionet } from 'genlayer-js/chains';

export const RPC_URL = 'https://studio.genlayer.com/api';

export interface CurtailmentHedge {
  hedge_id: number;
  generator: string;
  buyer: string;
  site_name: string;
  grid_region: string;
  capacity_mw: number;
  notional_pool: number;
  remaining_pool: number;
  carbon_credits_mwh: number;
  trigger_rule: string;
  status: string;
  events_settled: number;
}

export interface CurtailmentEvent {
  event_id: number;
  hedge_id: number;
  reporter: string;
  bulletin_url: string;
  window_label: string;
  status: string;
  severity: string;
  quote: string;
  slice_digest: string;
  payout_amount: number;
  credit_adjustment_mwh: number;
}

export interface GridDashboard {
  stats: {
    hedge_count: number;
    event_count: number;
    total_notional_locked: number;
    total_settled_payouts: number;
  };
  hedges: CurtailmentHedge[];
  events: CurtailmentEvent[];
}

export function shortHex(hex: string): string {
  if (!hex || hex.length < 12) return hex || '—';
  return `${hex.slice(0, 6)}…${hex.slice(-4)}`;
}

async function fundEphemeral(address: string) {
  await fetch(RPC_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'sim_fundAccount',
      params: [address, '1000000000000000000'],
    }),
  });
}

export async function readDashboard(contractAddress: string): Promise<GridDashboard> {
  const client = createClient({
    chain: { ...studionet, rpcUrls: { default: { http: [RPC_URL] } } },
  });
  const raw = await client.readContract({
    address: contractAddress as `0x${string}`,
    functionName: 'get_dashboard',
    args: [],
  });
  return typeof raw === 'string' ? JSON.parse(raw) : (raw as unknown as GridDashboard);
}

export async function sendWrite(
  contractAddress: string,
  functionName: string,
  args: any[]
): Promise<string> {
  const account = createAccount();
  await fundEphemeral(account.address);
  const client = createClient({
    chain: { ...studionet, rpcUrls: { default: { http: [RPC_URL] } } },
    account,
  });
  const txHash = await client.writeContract({
    address: contractAddress as `0x${string}`,
    functionName,
    args,
    value: 0n,
  });
  await client.waitForTransactionReceipt({
    hash: txHash,
    status: 'FINALIZED' as any,
    retries: 60,
    interval: 4000,
  });
  return String(txHash);
}
