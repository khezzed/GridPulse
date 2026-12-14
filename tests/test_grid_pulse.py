import json
import pathlib
import sys
import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "contracts"))

import genlayer as gl  # noqa: E402
from genlayer.types import Address  # noqa: E402
import grid_pulse as gp_mod  # noqa: E402

GENERATOR = Address("0x" + "11" * 20)
BUYER = Address("0x" + "22" * 20)
ATTACKER = Address("0x" + "99" * 20)

HOSTS = json.dumps(["ercot.com", "caiso.com", "raw.githubusercontent.com"])


class _Resp:
    def __init__(self, status: int, text: str):
        self.status = status
        self.body = text.encode("utf-8")


def _new_contract() -> gp_mod.GridPulse:
    gl.chain.emitted_transfers.clear()
    gl.message.timestamp = 1797260000
    gl.message.sender_address = GENERATOR
    gl.message.value = 0
    c = gp_mod.GridPulse()
    c.hedges = gl.storage.TreeMap()
    c.events = gl.storage.TreeMap()
    c.window_lock = gl.storage.TreeMap()
    c.bulletin_lock = gl.storage.TreeMap()
    c.claimable_wei = gl.storage.TreeMap()
    c.hedge_ids = gl.storage.DynArray()
    c.event_ids = gl.storage.DynArray()
    return c


def _open(c: gp_mod.GridPulse, notional: int = 100_000, credits: int = 1000, region: str = "CAISO") -> int:
    gl.message.sender_address = GENERATOR
    gl.message.value = notional
    return c.open_hedge(
        BUYER.as_hex,
        "Mojave Solar Park B",
        region,
        240,
        credits,
        "Trigger on CAISO economic dispatch curtailment or emergency shed.",
        HOSTS,
        86400,
    )


def test_advisory_then_emergency_caps_credits_and_conserves_gen(monkeypatch):
    c = _new_contract()
    hid = _open(c, 100_000, 1000, "CAISO")

    # Buyer reports advisory #1 -> 35% payout & 350 MWh credit adjustment
    gl.message.sender_address = BUYER
    eid1 = c.report_curtailment(hid, "https://caiso.com/adv-1.txt", "2026-12-14T18:00Z")

    # Replay of same window or same URL blocked immediately!
    with pytest.raises(gl.vm.UserError, match="Duplicate or already-settled"):
        c.report_curtailment(hid, "https://caiso.com/adv-2.txt", "2026-12-14T18:00Z")
    with pytest.raises(gl.vm.UserError, match="Duplicate or already-settled"):
        c.report_curtailment(hid, "https://caiso.com/adv-1.txt", "2026-12-14T19:00Z")

    doc1 = "CAISO economic dispatch curtailment advisory for Mojave Solar Park B, 84 MW reduced."
    monkeypatch.setattr(gl.nondet.web, "get", lambda _u: _Resp(200, doc1))
    monkeypatch.setattr(
        gl.nondet,
        "exec_prompt",
        lambda _p, response_format="json": json.dumps({
            "severity": gp_mod.SEV_ADVISORY,
            "curtailed_mw_note": "84 MW solar curtailed",
            "quote": "CAISO economic dispatch curtailment advisory for Mojave Solar Park B",
        }),
    )
    out1 = json.loads(c.settle_curtailment(eid1))
    assert out1["payout_wei"] == 35_000
    assert out1["credit_adjustment_mwh"] == 350
    assert out1["remaining_credits_mwh"] == 650

    # Emergency shed #2 on a new window -> capped at remaining 65,000 wei & remaining 650 MWh (NEVER >100%!)
    eid2 = c.report_curtailment(hid, "https://caiso.com/emg-2.txt", "2026-12-14T20:00Z")
    doc2 = "CAISO EEA Level 3 emergency shed across Mojave Solar Park B, forced shutdown."
    monkeypatch.setattr(gl.nondet.web, "get", lambda _u: _Resp(200, doc2))
    monkeypatch.setattr(
        gl.nondet,
        "exec_prompt",
        lambda _p, response_format="json": json.dumps({
            "severity": gp_mod.SEV_EMERGENCY,
            "curtailed_mw_note": "240 MW forced shed",
            "quote": "CAISO EEA Level 3 emergency shed across Mojave Solar Park B",
        }),
    )
    out2 = json.loads(c.settle_curtailment(eid2))
    assert out2["payout_wei"] == 65_000
    assert out2["credit_adjustment_mwh"] == 650
    assert out2["remaining_credits_mwh"] == 0

    # Buyer withdraws full 100,000 wei via CEI emit_transfer
    gl.message.sender_address = BUYER
    assert c.claim_payout() == 100_000
    assert gl.chain.emitted_transfers[-1] == (BUYER.as_hex.lower(), 100_000)

    acc = json.loads(c.get_accounting())
    assert acc["conservation_ok"] is True
    assert acc["total_credits_adjusted_mwh"] == 1000
    assert acc["locked_wei"] == 0


def test_access_control_host_guard_and_expiry_refund(monkeypatch):
    c = _new_contract()
    hid = _open(c, 50_000, 500, "ERCOT")

    # Third-party attacker cannot report curtailment on bilateral hedge
    gl.message.sender_address = ATTACKER
    with pytest.raises(gl.vm.UserError, match="Only hedge generator or buyer"):
        c.report_curtailment(hid, "https://ercot.com/eea3.txt", "2026-12-14T14:00Z")

    # Spoofed host rejected
    gl.message.sender_address = BUYER
    with pytest.raises(gl.vm.UserError, match="not in hedge allowed_bulletin_hosts"):
        c.report_curtailment(hid, "https://fake-grid.evil/eea3.txt", "2026-12-14T14:00Z")

    # Normal bulletin dismisses event and releases window lock
    eid = c.report_curtailment(hid, "https://ercot.com/normal.txt", "2026-12-14T10:00Z")
    doc = "ERCOT operating status NORMAL OPERATIONS with zero curtailment advisories."
    monkeypatch.setattr(gl.nondet.web, "get", lambda _u: _Resp(200, doc))
    monkeypatch.setattr(
        gl.nondet,
        "exec_prompt",
        lambda _p, response_format="json": json.dumps({
            "severity": gp_mod.SEV_NORMAL,
            "curtailed_mw_note": "0 MW",
            "quote": "ERCOT operating status NORMAL OPERATIONS with zero curtailment advisories.",
        }),
    )
    out = json.loads(c.settle_curtailment(eid))
    assert out["status"] == gp_mod.EVENT_DISMISSED
    assert out["payout_wei"] == 0

    # Hedge expires -> generator reclaims unused 50,000 wei
    gl.message.timestamp += 86401
    assert c.expire_hedge(hid) == 50_000
    gl.message.sender_address = GENERATOR
    assert c.claim_payout() == 50_000
    assert json.loads(c.get_accounting())["conservation_ok"] is True


def test_hallucinated_quote_and_transient_http(monkeypatch):
    c = _new_contract()
    hid = _open(c, 40_000, 400, "ERCOT")
    gl.message.sender_address = BUYER
    eid = c.report_curtailment(hid, "https://ercot.com/test.txt", "2026-12-14T15:00Z")

    # Transient HTTP 503 reverts without dismissing event
    monkeypatch.setattr(gl.nondet.web, "get", lambda _u: _Resp(503, "Overloaded"))
    with pytest.raises(gl.vm.UserError, match="TRANSIENT"):
        c.settle_curtailment(eid)

    # Hallucinated quote downgrades EMERGENCY_SHED to UNVERIFIABLE_SOURCE / DISMISSED
    monkeypatch.setattr(gl.nondet.web, "get", lambda _u: _Resp(200, "Unrelated news article about sports."))
    monkeypatch.setattr(
        gl.nondet,
        "exec_prompt",
        lambda _p, response_format="json": json.dumps({
            "severity": gp_mod.SEV_EMERGENCY,
            "curtailed_mw_note": "500 MW",
            "quote": "FABRICATED QUOTE NOT IN BULLETIN",
        }),
    )
    out = json.loads(c.settle_curtailment(eid))
    assert out["severity"] == gp_mod.SEV_UNVERIFIABLE
    assert out["status"] == gp_mod.EVENT_DISMISSED
    assert out["payout_wei"] == 0
