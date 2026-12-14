import json
import pathlib
from datetime import datetime, timezone

import requests
from genlayer_py import create_account, create_client
from genlayer_py.chains import studionet

ROOT = pathlib.Path(__file__).resolve().parent.parent
CONTRACT_PATH = ROOT / "contracts" / "grid_pulse.py"
OUT_PATH = ROOT / "deploy" / "studionet_deployment.json"
STUDIO_RPC = "https://studio.genlayer.com/api"
BULLETIN_URL = "https://www.rfc-editor.org/rfc/rfc2119.txt"


def _hex(h) -> str:
    s = h.hex() if isinstance(h, (bytes, bytearray)) else str(h)
    return s if s.startswith("0x") else f"0x{s}"


def fund(address: str) -> None:
    requests.post(
        STUDIO_RPC,
        json={"jsonrpc": "2.0", "id": 1, "method": "sim_fundAccount", "params": [address, "1000000000000000000"]},
        timeout=30,
    )


def get_fees(client) -> dict:
    est = client.estimate_transaction_fees()
    return {"distribution": est["distribution"], "feeValue": est["feeValue"]}


def wait_tx(client, tx_hash, label: str):
    print(f"  waiting for {label}: {_hex(tx_hash)}", flush=True)
    receipt = client.wait_for_transaction_receipt(
        transaction_hash=tx_hash,
        wait_until="finalized",
        retries=90,
        interval=4000,
    )
    print(f"  {label} -> status={receipt.get('status_name', receipt.get('status'))}", flush=True)
    return receipt


def main() -> None:
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    account = create_account()
    buyer = create_account()
    print(f"Deployer: {account.address}", flush=True)
    fund(account.address)

    client = create_client(chain=studionet, endpoint=STUDIO_RPC, account=account)
    code = CONTRACT_PATH.read_text(encoding="utf-8")

    deploy_tx = client.deploy_contract(code=code, args=[], fees=get_fees(client))
    deploy_rcpt = wait_tx(client, deploy_tx, "deploy GridPulse")
    contract_addr = (
        deploy_rcpt.get("data", {}).get("contract_address")
        or deploy_rcpt.get("contract_address")
        or deploy_rcpt.get("to_address")
    )
    assert contract_addr, f"Missing contract address: {deploy_rcpt}"
    print(f"Deployed GridPulse at: {contract_addr}", flush=True)

    tx1 = client.write_contract(
        address=contract_addr,
        function_name="open_hedge",
        args=[
            buyer.address,
            "West Texas Wind Array 4",
            "ERCOT",
            180,
            20000,
            1200,
            "Trigger on ERCOT EEA Level 2/3 or forced transmission curtailment.",
        ],
        fees=get_fees(client),
    )
    wait_tx(client, tx1, "open_hedge #1")

    tx2 = client.write_contract(
        address=contract_addr,
        function_name="open_hedge",
        args=[
            buyer.address,
            "Mojave Solar Park B",
            "CAISO",
            240,
            15000,
            900,
            "Trigger on CAISO Flex Alert or economic dispatch curtailment advisory.",
        ],
        fees=get_fees(client),
    )
    wait_tx(client, tx2, "open_hedge #2")

    tx3 = client.write_contract(
        address=contract_addr,
        function_name="report_curtailment",
        args=[1, BULLETIN_URL, "2026-12-14T16:00Z"],
        fees=get_fees(client),
    )
    wait_tx(client, tx3, "report_curtailment")

    tx4 = client.write_contract(
        address=contract_addr,
        function_name="settle_curtailment",
        args=[1],
        fees=get_fees(client),
    )
    wait_tx(client, tx4, "settle_curtailment (live web + LLM consensus)")

    dashboard = client.read_contract(address=contract_addr, function_name="get_dashboard", args=[])
    result = {
        "network": "studionet",
        "rpc_url": STUDIO_RPC,
        "explorer_url": f"https://explorer-studio.genlayer.com/address/{contract_addr}",
        "contract_name": "GridPulse",
        "contract_address": contract_addr,
        "deployer": account.address,
        "buyer": buyer.address,
        "deployed_at": datetime.now(timezone.utc).isoformat(),
        "transactions": {
            "deploy": _hex(deploy_tx),
            "open_hedge_1": _hex(tx1),
            "open_hedge_2": _hex(tx2),
            "report_curtailment": _hex(tx3),
            "settle_curtailment": _hex(tx4),
        },
        "dashboard": json.loads(dashboard) if isinstance(dashboard, str) else dashboard,
    }
    OUT_PATH.write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(f"Saved {OUT_PATH}", flush=True)


if __name__ == "__main__":
    main()
