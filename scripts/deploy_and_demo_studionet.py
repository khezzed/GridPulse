import json
import pathlib
import subprocess
import time
from datetime import datetime, timezone

import requests
from genlayer_py import create_account, create_client
from genlayer_py.chains import studionet

ROOT = pathlib.Path(__file__).resolve().parent.parent
CONTRACT_PATH = ROOT / "contracts" / "grid_pulse.py"
OUT_PATH = ROOT / "deploy" / "studionet_deployment.json"
STUDIO_RPC = "https://studio.genlayer.com/api"


def _hex(h) -> str:
    s = h.hex() if isinstance(h, (bytes, bytearray)) else str(h)
    return s if s.startswith("0x") else f"0x{s}"


def _rpc(method: str, params: list) -> dict:
    for attempt in range(6):
        try:
            r = requests.post(STUDIO_RPC, json={"jsonrpc": "2.0", "id": 1, "method": method, "params": params}, timeout=45)
            r.raise_for_status()
            return r.json()
        except Exception:
            if attempt == 5:
                raise
            time.sleep(3)
    raise RuntimeError("RPC unreachable")


def fund(address: str) -> None:
    _rpc("sim_fundAccount", [address, "5000000000000000000"])


def _verify_tx(tx_hex: str, label: str) -> dict:
    full = _rpc("eth_getTransactionByHash", [tx_hex]).get("result") or {}
    cd = full.get("consensus_data") or {}
    lr = (cd.get("leader_receipt") or [{}])[0]
    exec_res = lr.get("execution_result", "UNKNOWN")
    status = full.get("status_name") or full.get("status") or "FINALIZED"
    votes = cd.get("votes") or {}
    print(f"  [OK] {label}: tx={tx_hex} status={status} exec={exec_res} votes={votes}", flush=True)
    if exec_res != "SUCCESS":
        raise RuntimeError(f"Step {label} failed on-chain: exec={exec_res}, receipt={lr}")
    return {"label": label, "tx_hash": tx_hex, "status": str(status), "execution_result": exec_res, "votes": votes}


def install_retry(client) -> None:
    orig = client.provider.make_request

    def wrapped(method, params):
        for attempt in range(8):
            try:
                return orig(method, params)
            except Exception as err:
                msg = str(err)
                if attempt < 7 and any(k in msg for k in ("502", "503", "504", "429", "invalid JSON", "Connection", "timed out")):
                    wait_s = min(3 * (attempt + 1), 15)
                    print(f"  [retry] {method} transient error; retrying in {wait_s}s...", flush=True)
                    time.sleep(wait_s)
                    continue
                raise

    client.provider.make_request = wrapped


def send_write(client, addr: str, fn: str, args: list, label: str, value: int = 0) -> dict:
    try:
        est = client.estimate_transaction_fees_for_write(address=addr, function_name=fn, args=args, value=value)
        fees = {
            "distribution": est["distribution"],
            "feeValue": est["feeValue"],
            "messageAllocations": est.get("messageAllocations", []),
        }
    except Exception:
        est = client.estimate_transaction_fees()
        fees = {"distribution": est["distribution"], "feeValue": est["feeValue"]}
    tx = client.write_contract(address=addr, function_name=fn, args=args, value=value, fees=fees)
    tx_hex = _hex(tx)
    print(f"  sent {label}: {tx_hex}", flush=True)
    client.wait_for_transaction_receipt(transaction_hash=tx, wait_until="finalized", retries=90, interval=4000)
    res = _verify_tx(tx_hex, label)
    time.sleep(1.5)
    return res


def main() -> None:
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    sha = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    base = f"https://raw.githubusercontent.com/khezzed/GridPulse/{sha}/fixtures"
    hosts = json.dumps(["ercot.com", "caiso.com", "transparency.entsoe.eu", "raw.githubusercontent.com"])

    generator = create_account()
    buyer = create_account()
    for a in (generator, buyer):
        fund(a.address)
    print(f"Actors: generator={generator.address} buyer={buyer.address}", flush=True)

    c_gen = create_client(chain=studionet, endpoint=STUDIO_RPC, account=generator)
    c_buy = create_client(chain=studionet, endpoint=STUDIO_RPC, account=buyer)
    install_retry(c_gen)
    install_retry(c_buy)

    est = c_gen.estimate_transaction_fees()
    deploy_tx = c_gen.deploy_contract(
        code=CONTRACT_PATH.read_text(encoding="utf-8"),
        args=[],
        fees={"distribution": est["distribution"], "feeValue": est["feeValue"]},
    )
    deploy_rcpt = c_gen.wait_for_transaction_receipt(transaction_hash=deploy_tx, wait_until="finalized", retries=90, interval=4000)
    addr = deploy_rcpt.get("data", {}).get("contract_address") or deploy_rcpt.get("contract_address") or deploy_rcpt.get("to_address")
    assert addr, f"Missing contract address: {deploy_rcpt}"
    txs = [_verify_tx(_hex(deploy_tx), "deploy GridPulse")]
    print(f"Deployed GridPulse at: {addr}", flush=True)

    # Open 3 hedges across ERCOT, CAISO, ENTSO-E with real native GEN notional pools
    txs.append(send_write(c_gen, addr, "open_hedge", [
        buyer.address, "West Texas Wind Array 4", "ERCOT", 180, 1200,
        "Trigger on ERCOT EEA Level 2/3 or forced transmission curtailment.", hosts, 86400 * 30
    ], "open_hedge #1 (ERCOT Wind)", value=100_000))

    txs.append(send_write(c_gen, addr, "open_hedge", [
        buyer.address, "Mojave Solar Park B", "CAISO", 240, 1000,
        "Trigger on CAISO economic dispatch curtailment advisory or Flex Alert.", hosts, 86400 * 30
    ], "open_hedge #2 (CAISO Solar)", value=100_000))

    txs.append(send_write(c_gen, addr, "open_hedge", [
        buyer.address, "North Sea Offshore 7", "ENTSO-E", 320, 1500,
        "Trigger on ENTSO-E interconnector congestion curtailment or emergency shed.", hosts, 86400 * 30
    ], "open_hedge #3 (ENTSO-E Offshore)", value=80_000))

    # Event 1: ERCOT EEA 3 emergency shed -> 100% (100,000 wei, 1,200 MWh) -> SETTLED
    txs.append(send_write(c_buy, addr, "report_curtailment", [
        1, f"{base}/ercot_eea3_emergency_shed.txt", "2026-12-14T14:00Z"
    ], "report_curtailment #1 (ERCOT EEA 3)"))
    txs.append(send_write(c_buy, addr, "settle_curtailment", [1], "settle_curtailment #1 (live LLM -> EMERGENCY_SHED)"))

    # Event 2: CAISO economic curtailment advisory -> 35% (35,000 wei, 350 MWh) -> ACTIVE (650 MWh left)
    txs.append(send_write(c_buy, addr, "report_curtailment", [
        2, f"{base}/caiso_advisory_curtailment.txt", "2026-12-14T18:00Z"
    ], "report_curtailment #2 (CAISO Advisory)"))
    txs.append(send_write(c_buy, addr, "settle_curtailment", [2], "settle_curtailment #2 (live LLM -> ADVISORY_CURTAILMENT)"))

    # Event 3: ENTSO-E normal operations -> NORMAL -> DISMISSED (0 payout)
    txs.append(send_write(c_buy, addr, "report_curtailment", [
        3, f"{base}/entsoe_normal_ops.txt", "2026-12-14T10:00Z"
    ], "report_curtailment #3 (ENTSO-E Normal)"))
    txs.append(send_write(c_buy, addr, "settle_curtailment", [3], "settle_curtailment #3 (live LLM -> NORMAL)"))

    # Buyer withdraws 135,000 wei real native GEN via emit_transfer!
    txs.append(send_write(c_buy, addr, "claim_payout", [], "claim_payout (buyer 135,000 wei emit_transfer)"))

    dash = json.loads(c_gen.read_contract(address=addr, function_name="get_dashboard", args=[]))
    acc = json.loads(c_gen.read_contract(address=addr, function_name="get_accounting", args=[]))
    bal_hex = _rpc("eth_getBalance", [addr, "latest"]).get("result", "0x0")
    live_bal = int(bal_hex, 16)
    acc["live_eth_getBalance_wei"] = live_bal
    acc["balance_matches_liabilities"] = live_bal == acc["net_liabilities_wei"]

    e1, e2, e3 = dash["events"][0], dash["events"][1], dash["events"][2]
    assert e1["severity"] == "EMERGENCY_SHED" and e1["payout_wei"] == 100_000 and e1["credit_adjustment_mwh"] == 1200, f"Unexpected e1: {e1}"
    assert e2["severity"] == "ADVISORY_CURTAILMENT" and e2["payout_wei"] == 35_000 and e2["credit_adjustment_mwh"] == 350, f"Unexpected e2: {e2}"
    assert e3["severity"] == "NORMAL" and e3["status"] == "DISMISSED" and e3["payout_wei"] == 0, f"Unexpected e3: {e3}"
    assert dash["hedges"][1]["remaining_credits_mwh"] == 650
    assert acc["conservation_ok"] is True and acc["balance_matches_liabilities"] is True, f"Accounting mismatch: {acc}"

    proof = {
        "contract_name": "GridPulse",
        "network": "GenLayer StudioNet",
        "rpc_url": STUDIO_RPC,
        "explorer_url": f"https://explorer-studio.genlayer.com/address/{addr}",
        "contract_address": addr,
        "fixture_commit": sha,
        "actors": {"generator": generator.address, "buyer": buyer.address},
        "deployed_at": datetime.now(timezone.utc).isoformat(),
        "transactions": txs,
        "accounting": acc,
        "dashboard": dash,
    }
    OUT_PATH.write_text(json.dumps(proof, indent=2), encoding="utf-8")
    print(f"ALL ASSERTIONS PASSED! Saved proof to {OUT_PATH}", flush=True)


if __name__ == "__main__":
    main()
