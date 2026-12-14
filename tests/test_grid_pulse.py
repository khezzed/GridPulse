import json
import pathlib
import sys

import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "contracts"))

import genlayer as gl  # noqa: E402
from grid_pulse import (  # noqa: E402
    EVENT_DISMISSED,
    EVENT_VERIFIED,
    HEDGE_ACTIVE,
    HEDGE_SETTLED,
    SEV_ADVISORY,
    SEV_EMERGENCY,
    SEV_NORMAL,
    SEV_UNVERIFIABLE,
    GridPulse,
)


class _Resp:
    def __init__(self, status: int, text: str):
        self.status = status
        self.body = text.encode("utf-8")


def _new_contract() -> GridPulse:
    gp = GridPulse()
    gp.hedges = gl.storage.TreeMap()
    gp.events = gl.storage.TreeMap()
    gp.hedge_ids = gl.storage.DynArray()
    gp.event_ids = gl.storage.DynArray()
    return gp


BUYER = "0x" + "22" * 20


def test_emergency_shed_full_payout(monkeypatch):
    gp = _new_contract()
    hid = gp.open_hedge(
        BUYER,
        "West Texas Wind Array 4",
        "ERCOT",
        180,
        20000,
        1200,
        "Trigger on ERCOT EEA Level 2/3 or forced transmission curtailment.",
    )
    assert hid == 1

    eid = gp.report_curtailment(1, "https://example.org/ercot-alert", "2026-12-14T14:00Z")
    assert eid == 1

    doc = "ERCOT Operating Bulletin 2026-12-14T14:00Z: EEA Level 3 declared, mandatory wind generation shed ordered."
    monkeypatch.setattr(gl.nondet.web, "get", lambda _url: _Resp(200, doc))
    monkeypatch.setattr(
        gl.nondet,
        "exec_prompt",
        lambda _p, response_format="json": json.dumps({
            "severity": SEV_EMERGENCY,
            "quote": "EEA Level 3 declared, mandatory wind generation shed ordered.",
        }),
    )

    out = json.loads(gp.settle_curtailment(1))
    assert out["severity"] == SEV_EMERGENCY
    assert out["payout_amount"] == 20000
    assert out["credit_adjustment_mwh"] == 1200

    dash = json.loads(gp.get_dashboard())
    assert dash["hedges"][0]["status"] == HEDGE_SETTLED
    assert dash["hedges"][0]["remaining_pool"] == 0
    assert dash["events"][0]["status"] == EVENT_VERIFIED


def test_advisory_curtailment_partial_payout(monkeypatch):
    gp = _new_contract()
    gp.open_hedge(BUYER, "Mojave Solar Park", "CAISO", 240, 10000, 1000, "CAISO Flex Alert curtailment")
    gp.report_curtailment(1, "https://example.org/caiso", "2026-12-14T18:00Z")

    doc = "CAISO Grid Advisory 2026-12-14T18:00Z: Economic dispatch curtailment advisory active for Mojave Solar."
    monkeypatch.setattr(gl.nondet.web, "get", lambda _url: _Resp(200, doc))
    monkeypatch.setattr(
        gl.nondet,
        "exec_prompt",
        lambda _p, response_format="json": json.dumps({
            "severity": SEV_ADVISORY,
            "quote": "Economic dispatch curtailment advisory active for Mojave Solar.",
        }),
    )

    out = json.loads(gp.settle_curtailment(1))
    assert out["severity"] == SEV_ADVISORY
    assert out["payout_amount"] == 3500
    assert out["credit_adjustment_mwh"] == 350
    dash = json.loads(gp.get_dashboard())
    assert dash["hedges"][0]["status"] == HEDGE_ACTIVE
    assert dash["hedges"][0]["remaining_pool"] == 6500


def test_normal_grid_dismisses_event(monkeypatch):
    gp = _new_contract()
    gp.open_hedge(BUYER, "North Sea Offshore B", "ENTSO-E", 400, 15000, 2000, "Forced offshore curtailment")
    gp.report_curtailment(1, "https://example.org/entsoe", "2026-12-14T10:00Z")

    doc = "ENTSO-E Daily Grid Report: All North Sea interconnectors operating under normal conditions."
    monkeypatch.setattr(gl.nondet.web, "get", lambda _url: _Resp(200, doc))
    monkeypatch.setattr(
        gl.nondet,
        "exec_prompt",
        lambda _p, response_format="json": json.dumps({
            "severity": SEV_NORMAL,
            "quote": "All North Sea interconnectors operating under normal conditions.",
        }),
    )

    out = json.loads(gp.settle_curtailment(1))
    assert out["severity"] == SEV_NORMAL
    assert out["payout_amount"] == 0
    dash = json.loads(gp.get_dashboard())
    assert dash["events"][0]["status"] == EVENT_DISMISSED


def test_http_error_unverifiable(monkeypatch):
    gp = _new_contract()
    gp.open_hedge(BUYER, "Alpine Hydro", "ENTSO-E", 90, 5000, 400, "Curtailment")
    gp.report_curtailment(1, "https://example.org/503", "2026-12-14T12:00Z")
    monkeypatch.setattr(gl.nondet.web, "get", lambda _url: _Resp(503, "Unavailable"))

    out = json.loads(gp.settle_curtailment(1))
    assert out["severity"] == SEV_UNVERIFIABLE
    assert out["payout_amount"] == 0


def test_validation_guards():
    gp = _new_contract()
    with pytest.raises(gl.vm.UserError):
        gp.open_hedge("not-an-address", "Site", "ERCOT", 100, 1000, 100, "Rule")
    with pytest.raises(gl.vm.UserError):
        gp.open_hedge(BUYER, "Site", "ERCOT", 0, 1000, 100, "Rule")
