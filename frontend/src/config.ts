import type { GridDashboard } from './lib/genlayer';

export const CONTRACT_ADDRESS = '0xCCe3368193be3D85079397db5eA65f9699F474Fe';
export const EXPLORER_URL =
  'https://explorer-studio.genlayer.com/address/0xCCe3368193be3D85079397db5eA65f9699F474Fe';

export const FALLBACK_DASHBOARD: GridDashboard = {
  stats: {
    hedge_count: 2,
    event_count: 1,
    total_notional_locked: 35000,
    total_settled_payouts: 0,
  },
  hedges: [
    {
      hedge_id: 1,
      generator: '0x2D3c860c831f11b50fde5eD26ab553a28824abAb',
      buyer: '0x617d422fea9107aB871CB51f50170EdF50fCe669',
      site_name: 'West Texas Wind Array 4',
      grid_region: 'ERCOT',
      capacity_mw: 180,
      notional_pool: 20000,
      remaining_pool: 20000,
      carbon_credits_mwh: 1200,
      trigger_rule: 'Trigger on ERCOT EEA Level 2/3 or forced transmission curtailment.',
      status: 'ACTIVE',
      events_settled: 0,
    },
    {
      hedge_id: 2,
      generator: '0x2D3c860c831f11b50fde5eD26ab553a28824abAb',
      buyer: '0x617d422fea9107aB871CB51f50170EdF50fCe669',
      site_name: 'Mojave Solar Park B',
      grid_region: 'CAISO',
      capacity_mw: 240,
      notional_pool: 15000,
      remaining_pool: 15000,
      carbon_credits_mwh: 900,
      trigger_rule: 'Trigger on CAISO Flex Alert or economic dispatch curtailment advisory.',
      status: 'ACTIVE',
      events_settled: 0,
    },
  ],
  events: [
    {
      event_id: 1,
      hedge_id: 1,
      reporter: '0x2D3c860c831f11b50fde5eD26ab553a28824abAb',
      bulletin_url: 'https://www.rfc-editor.org/rfc/rfc2119.txt',
      window_label: '2026-12-14T16:00Z',
      status: 'DISMISSED',
      severity: 'UNVERIFIABLE_SOURCE',
      quote: '',
      slice_digest: '7fb6ed88527304c4bfb49d528ce850a7cf45534543baf840cd2911e54829f8ed',
      payout_amount: 0,
      credit_adjustment_mwh: 0,
    },
  ],
};
