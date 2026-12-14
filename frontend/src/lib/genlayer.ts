import { createAccount, createClient, generatePrivateKey } from 'genlayer-js';
import { studionet } from 'genlayer-js/chains';

export const RPC_URL = 'https://studio.genlayer.com/api';

export interface CurtailmentHedge {
  hedge_id: number;
  generator: string;
  buyer: string;
  site_name: string;
  grid_region: string;
  capacity_mw: number;
  notional_pool_wei: number;
  remaining_pool_wei: number;
  carbon_credits_mwh: number;
  remaining_credits_mwh: number;
  trigger_rule: string;
  allowed_hosts: string[];
  expiry_ts: number;
  pending_events: number;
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
  curtailed_mw_note: string;
  quote: string;
  slice_digest: string;
  payout_wei: number;
  credit_adjustment_mwh: number;
}

export interface GridDashboard {
  stats: {
    hedge_count: number;
    event_count: number;
    total_deposited_wei: number;
    locked_wei: number;
    claimable_pool_wei: number;
    withdrawn_wei: number;
    total_settled_payouts_wei: number;
    total_credits_adjusted_mwh: number;
    conservation_ok: boolean;
  };
  hedges: CurtailmentHedge[];
  events: CurtailmentEvent[];
}

export interface LiveGridEnvelope {
  dashboard: GridDashboard;
  contractBalanceWei: number;
  balanceMatchesLiabilities: boolean;
}

export function shortHex(hex: string): string {
  if (!hex || hex.length < 12) return hex || '—';
  return `${hex.slice(0, 6)}…${hex.slice(-4)}`;
}

export function formatWei(wei: number): string {
  if (!wei) return '0 wei';
  if (wei >= 1_000_000_000_000_000) {
    return `${(wei / 1e18).toFixed(6)} GEN`;
  }
  return `${wei.toLocaleString()} wei`;
}

async function rpcCall(method: string, params: unknown[]) {
  const r = await fetch(RPC_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  return r.json();
}

export function getOrCreateDemoKey(): `0x${string}` {
  const key = 'gridpulse_demo_pk_v2';
  let pk = localStorage.getItem(key) as `0x${string}` | null;
  if (!pk || !pk.startsWith('0x') || pk.length !== 66) {
    pk = generatePrivateKey();
    localStorage.setItem(key, pk);
  }
  return pk;
}

export function getDemoAccount() {
  return createAccount(getOrCreateDemoKey());
}

export async function ensureDemoFunded(address: string): Promise<void> {
  const balRes = await rpcCall('eth_getBalance', [address, 'latest']);
  const bal = BigInt(balRes?.result || '0x0');
  if (bal < 500_000_000_000_000_000n) {
    await rpcCall('sim_fundAccount', [address, '5000000000000000000']);
  }
}

export async function readLiveGrid(contractAddress: string): Promise<LiveGridEnvelope> {
  const client = createClient({
    chain: { ...studionet, rpcUrls: { default: { http: [RPC_URL] } } },
  });
  const [raw, balResp] = await Promise.all([
    client.readContract({
      address: contractAddress as `0x${string}`,
      functionName: 'get_dashboard',
      args: [],
    }),
    rpcCall('eth_getBalance', [contractAddress, 'latest']),
  ]);
  const dashboard: GridDashboard =
    typeof raw === 'string' ? JSON.parse(raw) : (raw as unknown as GridDashboard);
  const contractBalanceWei = Number(BigInt(balResp?.result || '0x0'));
  const netLiabilities = dashboard.stats.locked_wei + dashboard.stats.claimable_pool_wei;
  return {
    dashboard,
    contractBalanceWei,
    balanceMatchesLiabilities: contractBalanceWei === netLiabilities,
  };
}

export async function readClaimable(contractAddress: string, address: string): Promise<number> {
  const client = createClient({
    chain: { ...studionet, rpcUrls: { default: { http: [RPC_URL] } } },
  });
  const raw = await client.readContract({
    address: contractAddress as `0x${string}`,
    functionName: 'get_claimable',
    args: [address],
  });
  return Number(raw || 0);
}

export async function sendGridWrite(
  contractAddress: string,
  functionName: string,
  args: any[],
  opts: { valueWei?: bigint; signerMode: 'demo' | 'wallet'; walletAddress?: string }
): Promise<{ txHash: string; executionResult: string }> {
  const addr = contractAddress as `0x${string}`;
  const value = opts.valueWei ?? 0n;

  let client;
  if (opts.signerMode === 'wallet' && opts.walletAddress) {
    client = createClient({
      chain: { ...studionet, rpcUrls: { default: { http: [RPC_URL] } } },
      account: opts.walletAddress as `0x${string}`,
    });
  } else {
    const demoAcc = getDemoAccount();
    await ensureDemoFunded(demoAcc.address);
    client = createClient({
      chain: { ...studionet, rpcUrls: { default: { http: [RPC_URL] } } },
      account: demoAcc,
    });
  }

  let fees: any;
  try {
    const est = await client.estimateTransactionFeesForWrite({
      address: addr,
      functionName,
      args,
      value,
    });
    fees = {
      distribution: est.distribution,
      feeValue: est.feeValue,
      messageAllocations: est.messageAllocations ?? [],
    };
  } catch {
    const est = await client.estimateTransactionFees();
    fees = {
      distribution: est.distribution,
      feeValue: est.feeValue,
    };
  }

  const txHash = await client.writeContract({
    address: addr,
    functionName,
    args,
    value,
    fees,
  });

  await client.waitForTransactionReceipt({
    hash: txHash,
    waitUntil: 'finalized',
    retries: 90,
    interval: 4000,
  });

  const fullTx = (await rpcCall('eth_getTransactionByHash', [String(txHash)]))?.result || {};
  const leader = fullTx?.consensus_data?.leader_receipt?.[0] || {};
  const execRes = String(leader?.execution_result || 'UNKNOWN');
  if (execRes !== 'SUCCESS') {
    throw new Error(`On-chain execution failed (${execRes}) — verify party role, host allowlist, and dispatch window.`);
  }
  return { txHash: String(txHash), executionResult: execRes };
}
