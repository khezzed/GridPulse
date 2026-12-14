import React, { useEffect, useState } from 'react';
import { Zap, Wind, PlusCircle, RefreshCw, ExternalLink, AlertTriangle } from 'lucide-react';
import { CONTRACT_ADDRESS, EXPLORER_URL, FALLBACK_DASHBOARD } from './config';
import { GridDashboard, readDashboard, sendWrite, shortHex } from './lib/genlayer';

export default function App() {
  const [data, setData] = useState<GridDashboard>(FALLBACK_DASHBOARD);
  const [live, setLive] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busyMsg, setBusyMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [tab, setTab] = useState<'hedges' | 'events' | 'open' | 'report'>('hedges');

  const [buyerHex, setBuyerHex] = useState('0x2222222222222222222222222222222222222222');
  const [siteName, setSiteName] = useState('North Sea Offshore Wind 7');
  const [region, setRegion] = useState('ENTSO-E');
  const [capacity, setCapacity] = useState('320');
  const [pool, setPool] = useState('25000');
  const [credits, setCredits] = useState('1600');
  const [rule, setRule] = useState('Trigger on official ENTSO-E congestion curtailment or emergency shed.');

  const [evHid, setEvHid] = useState('1');
  const [evUrl, setEvUrl] = useState('https://www.rfc-editor.org/rfc/rfc2119.txt');
  const [evWindow, setEvWindow] = useState('2026-12-14T18:00Z');

  async function refresh() {
    setLoading(true);
    setErrMsg(null);
    try {
      const d = await readDashboard(CONTRACT_ADDRESS);
      setData(d);
      setLive(true);
    } catch {
      setLive(false);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  async function handleOpenHedge(e: React.FormEvent) {
    e.preventDefault();
    setErrMsg(null);
    setBusyMsg('Opening parametric curtailment hedge on GenLayer StudioNet…');
    try {
      await sendWrite(CONTRACT_ADDRESS, 'open_hedge', [
        buyerHex,
        siteName,
        region,
        Number(capacity),
        Number(pool),
        Number(credits),
        rule,
      ]);
      await refresh();
      setTab('hedges');
      setBusyMsg(null);
    } catch (err: any) {
      setBusyMsg(null);
      setErrMsg(err?.message || String(err));
    }
  }

  async function handleReport(e: React.FormEvent) {
    e.preventDefault();
    setErrMsg(null);
    setBusyMsg('Filing grid curtailment bulletin on GenLayer StudioNet…');
    try {
      await sendWrite(CONTRACT_ADDRESS, 'report_curtailment', [
        Number(evHid),
        evUrl,
        evWindow,
      ]);
      await refresh();
      setTab('events');
      setBusyMsg(null);
    } catch (err: any) {
      setBusyMsg(null);
      setErrMsg(err?.message || String(err));
    }
  }

  async function handleSettle(eventId: number) {
    setErrMsg(null);
    setBusyMsg(`Settling curtailment event #${eventId} via live ISO bulletin + LLM consensus…`);
    try {
      await sendWrite(CONTRACT_ADDRESS, 'settle_curtailment', [eventId]);
      await refresh();
      setBusyMsg(null);
    } catch (err: any) {
      setBusyMsg(null);
      setErrMsg(err?.message || String(err));
    }
  }

  function badgeTone(s: string) {
    if (s === 'ACTIVE' || s === 'NORMAL' || s === 'VERIFIED') return 'ok';
    if (s === 'ADVISORY_CURTAILMENT' || s === 'PENDING') return 'warn';
    if (s === 'EMERGENCY_SHED' || s === 'SETTLED') return 'danger';
    return 'neutral';
  }

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-badge"><Zap size={22} /></div>
          <div>
            <h1>GridPulse</h1>
            <p>Autonomous Renewable Energy Grid Curtailment &amp; Carbon Credit Settlement on GenLayer</p>
          </div>
        </div>
        <div className="pill-row">
          <span className="pill">
            <span className={`dot ${live ? '' : 'warn'}`} />
            {live ? 'Live StudioNet RPC' : 'Snapshot Fallback'}
          </span>
          <a className="pill" href={EXPLORER_URL} target="_blank" rel="noreferrer">
            <code>{shortHex(CONTRACT_ADDRESS)}</code> <ExternalLink size={13} />
          </a>
          <button className="secondary" onClick={refresh} disabled={loading}>
            <RefreshCw size={13} style={{ verticalAlign: '-2px', marginRight: 5 }} />
            Refresh
          </button>
        </div>
      </header>

      <section className="stats-grid">
        <div className="stat-card">
          <div className="stat-label">Active / Settled Hedges</div>
          <div className="stat-value">{data.stats.hedge_count}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Curtailment Events</div>
          <div className="stat-value">{data.stats.event_count}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Total Notional Locked</div>
          <div className="stat-value">{data.stats.total_notional_locked.toLocaleString()}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Total Parametric Payouts</div>
          <div className="stat-value" style={{ color: 'var(--ok)' }}>{data.stats.total_settled_payouts.toLocaleString()}</div>
        </div>
      </section>

      {busyMsg && <div className="banner">{busyMsg}</div>}
      {errMsg && <div className="banner err">{errMsg}</div>}

      <div className="tabs">
        <button className={`tab ${tab === 'hedges' ? 'active' : ''}`} onClick={() => setTab('hedges')}>
          <Wind size={14} style={{ verticalAlign: '-2px', marginRight: 6 }} />
          Curtailment Hedges ({data.hedges.length})
        </button>
        <button className={`tab ${tab === 'events' ? 'active' : ''}`} onClick={() => setTab('events')}>
          <AlertTriangle size={14} style={{ verticalAlign: '-2px', marginRight: 6 }} />
          Grid Events ({data.events.length})
        </button>
        <button className={`tab ${tab === 'open' ? 'active' : ''}`} onClick={() => setTab('open')}>
          <PlusCircle size={14} style={{ verticalAlign: '-2px', marginRight: 6 }} />
          Open Hedge
        </button>
        <button className={`tab ${tab === 'report' ? 'active' : ''}`} onClick={() => setTab('report')}>
          <PlusCircle size={14} style={{ verticalAlign: '-2px', marginRight: 6 }} />
          Report Curtailment
        </button>
      </div>

      {tab === 'hedges' && (
        <div className="grid-2">
          {data.hedges.map((h) => (
            <div className="card" key={h.hedge_id}>
              <div className="card-head">
                <div>
                  <h3>#{h.hedge_id} {h.site_name}</h3>
                  <div className="sub">{h.grid_region} · {h.capacity_mw} MW · Buyer <code>{shortHex(h.buyer)}</code></div>
                </div>
                <span className={`badge ${badgeTone(h.status)}`}>{h.status}</span>
              </div>
              <div className="sub">{h.trigger_rule}</div>
              <div className="kv"><span>Notional Pool (Remaining / Total)</span><span>{h.remaining_pool.toLocaleString()} / {h.notional_pool.toLocaleString()}</span></div>
              <div className="kv"><span>Carbon Credits Committed</span><span>{h.carbon_credits_mwh.toLocaleString()} MWh</span></div>
              <div className="kv"><span>Events Settled</span><span>{h.events_settled}</span></div>
            </div>
          ))}
        </div>
      )}

      {tab === 'events' && (
        <div className="grid-2">
          {data.events.map((ev) => (
            <div className="card" key={ev.event_id}>
              <div className="card-head">
                <div>
                  <h3>Event #{ev.event_id} <span className="sub">→ Hedge #{ev.hedge_id} ({ev.window_label})</span></h3>
                  <div className="sub">Reporter: <code>{shortHex(ev.reporter)}</code></div>
                </div>
                <span className={`badge ${badgeTone(ev.severity || ev.status)}`}>{ev.severity || ev.status}</span>
              </div>
              {ev.quote && <div className="quote">“{ev.quote}”</div>}
              <div className="kv"><span>Parametric Payout / Credit Adj</span><span>{ev.payout_amount.toLocaleString()} / {ev.credit_adjustment_mwh} MWh</span></div>
              <div className="kv">
                <span>Grid Bulletin</span>
                <a href={ev.bulletin_url} target="_blank" rel="noreferrer">View Bulletin <ExternalLink size={12} /></a>
              </div>
              {ev.status === 'PENDING' && (
                <button className="primary" onClick={() => handleSettle(ev.event_id)} disabled={!!busyMsg}>
                  Verify Bulletin &amp; Settle On-Chain
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {tab === 'open' && (
        <form className="card form-grid" onSubmit={handleOpenHedge}>
          <h3>Open Parametric Renewable Curtailment Hedge</h3>
          <label>Offtaker / Buyer Address<input value={buyerHex} onChange={(e) => setBuyerHex(e.target.value)} required /></label>
          <label>Generation Site Name<input value={siteName} onChange={(e) => setSiteName(e.target.value)} required /></label>
          <label>Grid Region (ERCOT / CAISO / ENTSO-E / PJM)<input value={region} onChange={(e) => setRegion(e.target.value)} required /></label>
          <label>Nameplate Capacity (MW)<input type="number" value={capacity} onChange={(e) => setCapacity(e.target.value)} required /></label>
          <label>Notional Payout Pool<input type="number" value={pool} onChange={(e) => setPool(e.target.value)} required /></label>
          <label>Carbon Credits Committed (MWh)<input type="number" value={credits} onChange={(e) => setCredits(e.target.value)} required /></label>
          <label>Curtailment Trigger Rule<textarea rows={2} value={rule} onChange={(e) => setRule(e.target.value)} required /></label>
          <button className="primary" type="submit" disabled={!!busyMsg}>Open Hedge On-Chain</button>
        </form>
      )}

      {tab === 'report' && (
        <form className="card form-grid" onSubmit={handleReport}>
          <h3>Report Grid Curtailment Event</h3>
          <label>Target Hedge ID<input type="number" value={evHid} onChange={(e) => setEvHid(e.target.value)} required /></label>
          <label>Official Grid / Weather Bulletin URL<input value={evUrl} onChange={(e) => setEvUrl(e.target.value)} required /></label>
          <label>Dispatch Window Label<input value={evWindow} onChange={(e) => setEvWindow(e.target.value)} required /></label>
          <button className="primary" type="submit" disabled={!!busyMsg}>Report Curtailment On-Chain</button>
        </form>
      )}
    </div>
  );
}
