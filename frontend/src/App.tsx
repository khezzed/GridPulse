import React, { useEffect, useState } from 'react';
import {
  Zap, Wind, AlertTriangle, PlusCircle, RefreshCw, ExternalLink,
  Wallet, CheckCircle2, Coins
} from 'lucide-react';
import { CONTRACT_ADDRESS, EXPLORER_URL, FALLBACK_DASHBOARD, FIXTURE_BASE_URL } from './config';
import {
  formatWei,
  getDemoAccount,
  GridDashboard,
  readClaimable,
  readLiveGrid,
  sendGridWrite,
  shortHex,
} from './lib/genlayer';

export default function App() {
  const [data, setData] = useState<GridDashboard>(FALLBACK_DASHBOARD);
  const [live, setLive] = useState(false);
  const [contractBalWei, setContractBalWei] = useState<number>(
    FALLBACK_DASHBOARD.stats.locked_wei + FALLBACK_DASHBOARD.stats.claimable_pool_wei
  );
  const [parityOk, setParityOk] = useState(true);
  const [loading, setLoading] = useState(false);

  const [signerMode, setSignerMode] = useState<'demo' | 'wallet'>('demo');
  const [walletAddr, setWalletAddr] = useState<string>('');
  const [demoAddr] = useState<string>(() => getDemoAccount().address);
  const [claimableWei, setClaimableWei] = useState<number>(0);

  const [tab, setTab] = useState<'hedges' | 'events' | 'open' | 'report'>('hedges');
  const [regionFilter, setRegionFilter] = useState<string>('ALL');
  const [busyMsg, setBusyMsg] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const activeAddress = signerMode === 'wallet' && walletAddr ? walletAddr : demoAddr;

  // Open hedge form
  const [buyerHex, setBuyerHex] = useState<string>(demoAddr);
  const [siteName, setSiteName] = useState('Panhandle Wind Cluster 9');
  const [region, setRegion] = useState('ERCOT');
  const [capacity, setCapacity] = useState('210');
  const [notionalWei, setNotionalWei] = useState('50000');
  const [credits, setCredits] = useState('1000');
  const [rule, setRule] = useState('Trigger on ERCOT EEA Level 2/3 or forced transmission curtailment.');

  // Report curtailment form
  const [evHid, setEvHid] = useState('1');
  const [evUrl, setEvUrl] = useState(`${FIXTURE_BASE_URL}/ercot_eea3_emergency_shed.txt`);
  const [evWindow, setEvWindow] = useState('2026-12-15T14:00Z');

  async function refresh() {
    setLoading(true);
    try {
      const env = await readLiveGrid(CONTRACT_ADDRESS);
      setData(env.dashboard);
      setContractBalWei(env.contractBalanceWei);
      setParityOk(env.balanceMatchesLiabilities);
      setLive(true);
      const cl = await readClaimable(CONTRACT_ADDRESS, activeAddress);
      setClaimableWei(cl);
    } catch {
      setLive(false);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refresh();
  }, [activeAddress]);

  async function connectWallet() {
    setErrMsg(null);
    const eth = (window as any).ethereum;
    if (!eth) {
      setErrMsg('No injected wallet (MetaMask) detected — use the funded StudioNet Demo Signer instead.');
      return;
    }
    try {
      const accounts: string[] = await eth.request({ method: 'eth_requestAccounts' });
      if (accounts[0]) {
        setWalletAddr(accounts[0]);
        setBuyerHex(accounts[0]);
        setSignerMode('wallet');
      }
    } catch (e: any) {
      setErrMsg(e?.message || 'Wallet connection canceled.');
    }
  }

  async function runTx(
    label: string,
    fn: string,
    args: any[],
    valueWei: bigint = 0n,
    nextTab?: 'hedges' | 'events'
  ) {
    setErrMsg(null);
    setOkMsg(null);
    setBusyMsg(`${label} (estimating StudioNet fees & awaiting finality)…`);
    try {
      const res = await sendGridWrite(CONTRACT_ADDRESS, fn, args, {
        valueWei,
        signerMode,
        walletAddress: walletAddr,
      });
      await refresh();
      setBusyMsg(null);
      setOkMsg(`${label} finalized on StudioNet (${shortHex(res.txHash)}).`);
      if (nextTab) setTab(nextTab);
    } catch (err: any) {
      setBusyMsg(null);
      setErrMsg(err?.message || String(err));
    }
  }

  function handleOpenHedge(e: React.FormEvent) {
    e.preventDefault();
    const hosts = ['ercot.com', 'caiso.com', 'transparency.entsoe.eu', 'raw.githubusercontent.com'];
    runTx(
      'Opening curtailment hedge',
      'open_hedge',
      [buyerHex, siteName, region, Number(capacity), Number(credits), rule, JSON.stringify(hosts), 86400 * 30],
      BigInt(notionalWei),
      'hedges'
    );
  }

  function handleReport(e: React.FormEvent) {
    e.preventDefault();
    runTx(
      'Reporting curtailment bulletin',
      'report_curtailment',
      [Number(evHid), evUrl, evWindow],
      0n,
      'events'
    );
  }

  const totalCapacityMw = data.hedges.reduce((s, h) => s + h.capacity_mw, 0);
  const filteredHedges =
    regionFilter === 'ALL' ? data.hedges : data.hedges.filter((h) => h.grid_region === regionFilter);

  return (
    <div className="page">
      <header className="masthead">
        <div className="masthead-brand">
          <div className="bolt-icon"><Zap size={24} /></div>
          <div>
            <h1>GridPulse Dispatch Desk</h1>
            <p>Bilateral Renewable Curtailment &amp; Carbon-Credit Parametric Escrow on GenLayer</p>
          </div>
        </div>
        <div className="meta-chips">
          <span className="mchip">{live ? '● Live StudioNet' : '○ Snapshot'}</span>
          <span className={`mchip ${parityOk && data.stats.conservation_ok ? 'ok' : ''}`}>
            <CheckCircle2 size={13} /> Escrow Parity: {formatWei(contractBalWei)}
          </span>
          <span className="mchip">
            <a href={EXPLORER_URL} target="_blank" rel="noreferrer">
              <code>{shortHex(CONTRACT_ADDRESS)}</code> <ExternalLink size={12} />
            </a>
          </span>
          <button className="action-btn primary" onClick={refresh} disabled={loading}>
            <RefreshCw size={13} /> Refresh
          </button>
        </div>
      </header>

      <section className="summary-strip">
        <div className="metric-tile">
          <div className="metric-label">Insured Nameplate Capacity</div>
          <div className="metric-val">{totalCapacityMw.toLocaleString()} MW</div>
        </div>
        <div className="metric-tile">
          <div className="metric-label">Escrow Locked (Native GEN)</div>
          <div className="metric-val">{formatWei(data.stats.locked_wei)}</div>
        </div>
        <div className="metric-tile">
          <div className="metric-label">Parametric Payouts Settled</div>
          <div className="metric-val" style={{ color: 'var(--emerald-dark)' }}>
            {formatWei(data.stats.total_settled_payouts_wei)}
          </div>
        </div>
        <div className="metric-tile">
          <div className="metric-label">Carbon Credits Adjusted</div>
          <div className="metric-val" style={{ color: '#0369a1' }}>
            {data.stats.total_credits_adjusted_mwh.toLocaleString()} MWh
          </div>
        </div>
      </section>

      <div className="wallet-strip">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <Wallet size={16} color="#059669" />
          <span>
            Active Party ({signerMode === 'wallet' ? 'MetaMask' : 'Funded StudioNet Demo Account'}):{' '}
            <code>{shortHex(activeAddress)}</code>
          </span>
          <span className="sub">· Claimable GEN: <strong>{formatWei(claimableWei)}</strong></span>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {claimableWei > 0 && (
            <button
              className="action-btn primary"
              disabled={!!busyMsg}
              onClick={() => runTx('Claiming settlement payout', 'claim_payout', [])}
            >
              <Coins size={14} /> Claim {formatWei(claimableWei)}
            </button>
          )}
          <button
            className="action-btn ghost"
            onClick={() => (signerMode === 'wallet' ? setSignerMode('demo') : connectWallet())}
          >
            {signerMode === 'wallet' ? 'Switch to Demo Signer' : 'Connect Wallet'}
          </button>
        </div>
      </div>

      {busyMsg && <div className="notice">{busyMsg}</div>}
      {okMsg && <div className="notice ok">{okMsg}</div>}
      {errMsg && <div className="notice err">{errMsg}</div>}

      <div className="controls">
        <div className="seg-tabs">
          <button className={`seg-btn ${tab === 'hedges' ? 'active' : ''}`} onClick={() => setTab('hedges')}>
            <Wind size={14} style={{ verticalAlign: '-2px', marginRight: 6 }} />
            Hedge Portfolio ({data.hedges.length})
          </button>
          <button className={`seg-btn ${tab === 'events' ? 'active' : ''}`} onClick={() => setTab('events')}>
            <AlertTriangle size={14} style={{ verticalAlign: '-2px', marginRight: 6 }} />
            Dispatch Settlement Log ({data.events.length})
          </button>
          <button className={`seg-btn ${tab === 'open' ? 'active' : ''}`} onClick={() => setTab('open')}>
            <PlusCircle size={14} style={{ verticalAlign: '-2px', marginRight: 6 }} />
            Open Bilateral Hedge
          </button>
          <button className={`seg-btn ${tab === 'report' ? 'active' : ''}`} onClick={() => setTab('report')}>
            <PlusCircle size={14} style={{ verticalAlign: '-2px', marginRight: 6 }} />
            Report Curtailment
          </button>
        </div>

        {tab === 'hedges' && (
          <div className="region-pills">
            {['ALL', 'ERCOT', 'CAISO', 'ENTSO-E', 'PJM'].map((r) => (
              <button
                key={r}
                className={`rpill ${regionFilter === r ? 'active' : ''}`}
                onClick={() => setRegionFilter(r)}
              >
                {r}
              </button>
            ))}
          </div>
        )}
      </div>

      {tab === 'hedges' && (
        <div className="hedge-grid">
          {filteredHedges.map((h) => {
            const poolPct = h.notional_pool_wei > 0 ? Math.round((h.remaining_pool_wei / h.notional_pool_wei) * 100) : 0;
            const credPct = h.carbon_credits_mwh > 0 ? Math.round((h.remaining_credits_mwh / h.carbon_credits_mwh) * 100) : 0;
            return (
              <div className="hedge-card" key={h.hedge_id}>
                <div className="card-hd">
                  <div>
                    <h3>#{h.hedge_id} {h.site_name}</h3>
                    <div className="sub">
                      <strong>{h.grid_region}</strong> · {h.capacity_mw} MW · Settled Events: {h.events_settled}
                    </div>
                  </div>
                  <span className={`tag ${h.status}`}>{h.status}</span>
                </div>

                <div className="sub">{h.trigger_rule}</div>

                <div className="bar-group">
                  <div className="bar-meta">
                    <span>Notional GEN Remaining</span>
                    <span>{formatWei(h.remaining_pool_wei)} / {formatWei(h.notional_pool_wei)} ({poolPct}%)</span>
                  </div>
                  <div className="bar-track"><div className="bar-fill" style={{ width: `${poolPct}%` }} /></div>
                </div>

                <div className="bar-group">
                  <div className="bar-meta">
                    <span>Carbon Credits Remaining</span>
                    <span>{h.remaining_credits_mwh.toLocaleString()} / {h.carbon_credits_mwh.toLocaleString()} MWh ({credPct}%)</span>
                  </div>
                  <div className="bar-track"><div className="bar-fill carbon" style={{ width: `${credPct}%` }} /></div>
                </div>

                <div className="sub">
                  Generator <code>{shortHex(h.generator)}</code> → Offtaker <code>{shortHex(h.buyer)}</code>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {tab === 'events' && (
        <div className="table-card">
          <table>
            <thead>
              <tr>
                <th>Event / Window</th>
                <th>Severity &amp; MW Impact</th>
                <th>Bulletin &amp; Verbatim Consensus Quote</th>
                <th>Payout / Carbon Adj</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {data.events.map((ev) => (
                <tr key={ev.event_id}>
                  <td>
                    <strong>Event #{ev.event_id}</strong> → Hedge #{ev.hedge_id}
                    <div className="sub">{ev.window_label}</div>
                    <div className="sub">By <code>{shortHex(ev.reporter)}</code></div>
                  </td>
                  <td>
                    <span className={`tag ${ev.severity || ev.status}`}>{ev.severity || ev.status}</span>
                    {ev.curtailed_mw_note && <div className="sub" style={{ marginTop: 6 }}>{ev.curtailed_mw_note}</div>}
                  </td>
                  <td>
                    <a href={ev.bulletin_url} target="_blank" rel="noreferrer">View ISO Bulletin ↗</a>
                    {ev.quote && <div className="quote-inline">“{ev.quote}”</div>}
                  </td>
                  <td>
                    <strong>{formatWei(ev.payout_wei)}</strong>
                    <div className="sub">-{ev.credit_adjustment_mwh.toLocaleString()} MWh credits</div>
                  </td>
                  <td>
                    {ev.status === 'PENDING' ? (
                      <button
                        className="action-btn primary"
                        disabled={!!busyMsg}
                        onClick={() => runTx(`Settling event #${ev.event_id}`, 'settle_curtailment', [ev.event_id])}
                      >
                        Settle On-Chain
                      </button>
                    ) : (
                      <span className={`tag ${ev.status}`}>{ev.status}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'open' && (
        <form className="form-box" onSubmit={handleOpenHedge}>
          <h3>Open Native GEN Bilateral Curtailment Hedge</h3>
          <label>
            Offtaker / Buyer Address (defaults to your active signer so you can test reporting &amp; claiming)
            <input value={buyerHex} onChange={(e) => setBuyerHex(e.target.value)} required />
          </label>
          <label>Generation Site Name<input value={siteName} onChange={(e) => setSiteName(e.target.value)} required /></label>
          <label>
            Grid Region
            <select value={region} onChange={(e) => setRegion(e.target.value)}>
              {['ERCOT', 'CAISO', 'ENTSO-E', 'PJM', 'SPP', 'MISO'].map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <label>Nameplate Capacity (MW)<input type="number" min="1" value={capacity} onChange={(e) => setCapacity(e.target.value)} required /></label>
            <label>Carbon Credits Committed (MWh)<input type="number" min="0" value={credits} onChange={(e) => setCredits(e.target.value)} required /></label>
          </div>
          <label>Native GEN Notional Deposit (wei via msg.value)<input type="number" min="1" value={notionalWei} onChange={(e) => setNotionalWei(e.target.value)} required /></label>
          <label>Curtailment Trigger Rule<textarea rows={2} value={rule} onChange={(e) => setRule(e.target.value)} required /></label>
          <button className="action-btn primary" type="submit" disabled={!!busyMsg}>Deposit GEN &amp; Open Hedge</button>
        </form>
      )}

      {tab === 'report' && (
        <form className="form-box" onSubmit={handleReport}>
          <h3>Report Grid Curtailment Bulletin (Generator or Buyer Only)</h3>
          <div className="sub">
            Only the hedge&apos;s generator or buyer address may file a curtailment report. Open a hedge with your active signer first to run an interactive end-to-end settlement.
          </div>
          <label>Target Hedge ID<input type="number" min="1" value={evHid} onChange={(e) => setEvHid(e.target.value)} required /></label>
          <label>Official Grid Bulletin URL (trusted host allowlist enforced)<input value={evUrl} onChange={(e) => setEvUrl(e.target.value)} required /></label>
          <label>Dispatch Window Label (unique per hedge)<input value={evWindow} onChange={(e) => setEvWindow(e.target.value)} required /></label>
          <button className="action-btn primary" type="submit" disabled={!!busyMsg}>File Curtailment Event On-Chain</button>
        </form>
      )}
    </div>
  );
}
