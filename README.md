# GridPulse — Bilateral Renewable Grid Curtailment & Carbon-Credit Settlement Desk

**GridPulse** is a full-stack GenLayer application (`# v0.4.0` Intelligent Contract + React/Vite/TypeScript dispatch console) for bilateral renewable energy curtailment hedges and proportional carbon-credit MWh reconciliation across ERCOT, CAISO, ENTSO-E, PJM, SPP, and MISO. Generators lock real native GEN notional pools (`@gl.public.write.payable`) bound to an offtaker (`buyer`), trusted grid/weather bulletin hosts, and expiry timestamp. When a party files a curtailment bulletin for a dispatch window, GenLayer validators fetch the live notice, reach LLM consensus on severity (`EMERGENCY_SHED` 100%, `ADVISORY_CURTAILMENT` 35%, `NORMAL` 0%), decrement remaining MWh carbon credits strictly capped at 100%, and credit native GEN payouts to the offtaker for CEI pull withdrawal (`claim_payout()`).

## Live Links & Verified StudioNet Deployment

- **Live Web App (Vercel):** [https://gridpulse-zeta.vercel.app](https://gridpulse-zeta.vercel.app)
- **GenLayer StudioNet Contract:** [`0x40d27e82efeDBB849ffC8B0B63155c3b4F33E0f2`](https://explorer-studio.genlayer.com/address/0x40d27e82efeDBB849ffC8B0B63155c3b4F33E0f2)
- **Live Escrow Conservation Proof (11/11 FINALIZED, SUCCESS, unanimous validator agreement):**
  - `total_deposited_wei`: `280,000` | `locked_wei`: `145,000` | `claimable_pool_wei`: `0` | `withdrawn_wei`: `135,000`
  - `total_credits_adjusted_mwh`: `1,550 MWh`
  - `live_eth_getBalance_wei`: **`145,000`** == `net_liabilities_wei` (`145,000`) — `conservation_ok: true`, `balance_matches_liabilities: true`
- **Live Consensus Outcomes Verified On-Chain:**
  1. **ERCOT — West Texas Wind Array 4 (180 MW):** `settle_curtailment(1)` (`0x1ebd37271b88de09f08bab0ad5951c25e38e20c608421b877f9eb447f791c46a`) → `EMERGENCY_SHED` (`180 MW wind shed`), **100,000 wei** + **1,200 MWh** adjusted, hedge → `SETTLED`.
  2. **CAISO — Mojave Solar Park B (240 MW):** `settle_curtailment(2)` (`0x5e58f668064cf8272d15920d3d3e2869dadd5959997e4db9a835a31bd61a0f5b`) → `ADVISORY_CURTAILMENT` (`84 MW solar curtailed`), **35,000 wei** + **350 MWh** adjusted, `650 MWh` and `65,000 wei` remaining (`ACTIVE`).
  3. **ENTSO-E — North Sea Offshore 7 (320 MW):** `settle_curtailment(3)` (`0x5665685a3552e5cf9a8f18bc72052afa92b99d572202dfbde8c2c8da02aaab6c`) → `NORMAL` (`DISMISSED`, `0 wei`, `0 MWh`).
  4. **Offtaker GEN Withdrawal:** `claim_payout()` (`0x21c5c2531b6de3fa6e3db53e5d646a99a9672dcd441aa478bb0b317f38964746`) → `135,000 wei` withdrawn via `emit_transfer`.

Full transaction proof is stored in [`deploy/studionet_deployment.json`](deploy/studionet_deployment.json).

## Architecture & Security Hardening

- **`contracts/grid_pulse.py`** — Native GEN escrow (`open_hedge`, `report_curtailment`, `settle_curtailment`, `expire_hedge`, `claim_payout`), bilateral generator/buyer access control, ISO/weather host allowlist, anti-replay double locking on both `(hedge_id, window_label)` and `(hedge_id, bulletin_url)`, strictly capped remaining carbon-credit MWh tracking, verbatim-quote grounding, and live balance conservation (`get_accounting`, `get_dashboard`, `get_claimable`).
- **`frontend/`** — Daylight climate-tech React + Vite + TypeScript dispatch desk wired to StudioNet via `genlayer-js` with `estimateTransactionFeesForWrite()`, region filtering (`ERCOT / CAISO / ENTSO-E / PJM`), dual GEN + MWh utilization bars, live `eth_getBalance` escrow parity badge, and dual signer mode (MetaMask or auto-funded demo wallet).
- **`tests/`** — Full contract-level unit test suite covering advisory + emergency credit capping, replay prevention, party access control, host allowlists, hedge expiry refunds, transient HTTP reverts, and hallucinated-quote rejection (3/3 passing).

## Local Development & Verification

```bash
# Contract tests
pip install -r requirements.txt
pytest tests/ -q

# Frontend dev server
cd frontend
npm install
npm run dev
```
