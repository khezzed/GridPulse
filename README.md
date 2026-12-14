# GridPulse — Autonomous Renewable Energy Grid Curtailment & Carbon Credit Settlement

**GridPulse** is a full-stack GenLayer application that automates parametric curtailment hedges and carbon-credit MWh adjustments for wind and solar generators across major power grids (ERCOT, CAISO, ENTSO-E, PJM). When a grid operator or weather service publishes a curtailment advisory or emergency load/generation shed bulletin, GridPulse fetches the live bulletin via `gl.nondet.web.get`, reaches prompt-injection-hardened multi-validator LLM consensus via `gl.vm.run_nondet`, and automatically settles tiered payouts (`ADVISORY_CURTAILMENT` 35%, `EMERGENCY_SHED` 100%) and proportional carbon-credit adjustments on-chain.

## Live Links

- **Live Web App (Vercel):** [https://gridpulse-zeta.vercel.app](https://gridpulse-zeta.vercel.app)
- **GenLayer StudioNet Contract:** [`0xCCe3368193be3D85079397db5eA65f9699F474Fe`](https://explorer-studio.genlayer.com/address/0xCCe3368193be3D85079397db5eA65f9699F474Fe)
- **Verified StudioNet Transactions:**
  - Deploy: `0x52a5700a4083c340901f7621998894914344245a787d4665595c7fee5bbf1c2c`
  - `open_hedge #1` (West Texas Wind Array 4 — ERCOT): `0x7a9ecf1c21884012c6d47a58e57dc3bfc428b3d321b7cb1ae5e85997ffd6bf60`
  - `open_hedge #2` (Mojave Solar Park B — CAISO): `0xcee74bb591c2acd19536e61104aba8d48109e5491c43e6fbfa08a025dda09723`
  - `report_curtailment`: `0x7a04787c9209f46116f1b1d9546ef5c8c7c28b9c0edcbcb8bef5fa17b5a73026`
  - `settle_curtailment` (live web + LLM consensus): `0x6f8063a2252f71a81ae1963086634742fa00947bdf873cdeb05c95403059d27e`

Full deployment proof is stored in [`deploy/studionet_deployment.json`](deploy/studionet_deployment.json).

## Architecture

- **`contracts/grid_pulse.py`** — GenVM v0.4.0 Intelligent Contract (`open_hedge`, `report_curtailment`, `settle_curtailment`, `get_dashboard`) with `gl.nondet.web.get` + `gl.vm.run_nondet` consensus and verbatim-quote validation.
- **`frontend/`** — React + Vite + TypeScript web application powered by `genlayer-js`, displaying live StudioNet hedges, grid curtailment events, and interactive on-chain hedge creation, reporting, and settlement workflows.
- **`tests/`** — Deterministic unit test suite covering emergency shed 100% settlement, advisory 35% partial settlement, normal-grid dismissal, and HTTP failure handling (5/5 passing).

## Local Development

```bash
# Run contract unit tests
pytest tests/ -q

# Run frontend locally
cd frontend
npm install
npm run dev
```
