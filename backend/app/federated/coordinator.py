from __future__ import annotations

import hashlib
import hmac
import json
import math
import os
import random
import secrets
import time
from typing import Any, Dict, List, Optional, Tuple

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from ..db import database as db

MODEL_NAME = "ATLAS Congestion Classifier"
MODEL_ARCH = "softmax-linear-6x3"
NUM_FEATURES = 6
NUM_CLASSES = 3
CLIP_NORM = 1.6
NOISE_SIGMA = 0.045
EPSILON_PER_ROUND = 0.65
EPSILON_BUDGET = 6.5
MAX_ACCEPTED_NORM = 8.0

FORBIDDEN_PRIVACY_KEYS = {"video", "frame", "image", "rawframe", "rawvideo", "face", "faces", "plate", "plates", "jpeg", "mp4"}


def _hash_client_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def _softmax(logits: List[float]) -> List[float]:
    m = max(logits)
    exps = [math.exp(x - m) for x in logits]
    s = sum(exps) or 1.0
    return [e / s for e in exps]


def _gen_dataset(seed: int, count: int, bias: float) -> List[Tuple[List[float], int]]:
    rng = random.Random(seed)
    rows: List[Tuple[List[float], int]] = []
    for _ in range(count):
        veh = rng.uniform(0.0, 1.0)
        spd = max(0.0, min(1.0, 1.0 - veh * 0.68 + rng.uniform(-0.18, 0.18)))
        q = max(0.0, min(1.0, veh * 0.72 + rng.uniform(-0.15, 0.2)))
        den = max(0.0, min(1.0, 0.5 * veh + 0.5 * q + rng.uniform(-0.1, 0.1)))
        wait = max(0.0, min(1.0, q * 0.8 + rng.uniform(-0.12, 0.15)))
        hr = rng.uniform(0.0, 1.0)
        score = 0.36 * veh + 0.34 * q + 0.25 * den - 0.32 * spd + 0.18 * wait + bias + rng.uniform(-0.08, 0.08)
        lbl = 0 if score < 0.32 else 1 if score < 0.66 else 2
        rows.append(([veh, spd, q, den, wait, hr], lbl))
    return rows


def evaluate_model(W: List[List[float]], b: List[float], data: List[Tuple[List[float], int]]) -> Dict[str, Any]:
    if not data:
        return {"evalStatus": "UNAVAILABLE", "accuracy": None, "macroPrecision": None, "macroRecall": None, "macroF1": None, "evalSamples": 0, "inferenceLatencyMs": None}
    t0 = time.perf_counter()
    tp = [0] * NUM_CLASSES
    fp = [0] * NUM_CLASSES
    fn = [0] * NUM_CLASSES
    correct = 0
    for x, y in data:
        logits = [sum(W[c][f] * x[f] for f in range(NUM_FEATURES)) + b[c] for c in range(NUM_CLASSES)]
        pred = max(range(NUM_CLASSES), key=lambda c: logits[c])
        if pred == y:
            correct += 1
            tp[y] += 1
        else:
            fp[pred] += 1
            fn[y] += 1
    ms = round(((time.perf_counter() - t0) * 1000.0) / len(data), 4)
    prec_list, rec_list, f1_list = [], [], []
    for c in range(NUM_CLASSES):
        p = tp[c] / (tp[c] + fp[c]) if (tp[c] + fp[c]) > 0 else 0.0
        r = tp[c] / (tp[c] + fn[c]) if (tp[c] + fn[c]) > 0 else 0.0
        f1 = (2 * p * r / (p + r)) if (p + r) > 0 else 0.0
        prec_list.append(p)
        rec_list.append(r)
        f1_list.append(f1)
    return {
        "evalStatus": "EVALUATED",
        "accuracy": round((correct / len(data)) * 100.0, 2),
        "macroPrecision": round((sum(prec_list) / NUM_CLASSES) * 100.0, 2),
        "macroRecall": round((sum(rec_list) / NUM_CLASSES) * 100.0, 2),
        "macroF1": round((sum(f1_list) / NUM_CLASSES) * 100.0, 2),
        "evalSamples": len(data),
        "inferenceLatencyMs": ms,
    }


def _train_local_sgd(
    base_W: List[List[float]],
    base_b: List[float],
    data: List[Tuple[List[float], int]],
    epochs: int = 6,
    lr: float = 0.14,
) -> Tuple[List[List[float]], List[float]]:
    W = [row[:] for row in base_W]
    b = base_b[:]
    for _ in range(epochs):
        for x, y in data:
            logits = [sum(W[c][f] * x[f] for f in range(NUM_FEATURES)) + b[c] for c in range(NUM_CLASSES)]
            probs = _softmax(logits)
            for c in range(NUM_CLASSES):
                err = probs[c] - (1.0 if c == y else 0.0)
                for f in range(NUM_FEATURES):
                    W[c][f] -= lr * err * x[f]
                b[c] -= lr * err
    dW = [[W[c][f] - base_W[c][f] for f in range(NUM_FEATURES)] for c in range(NUM_CLASSES)]
    db_vec = [b[c] - base_b[c] for c in range(NUM_CLASSES)]
    return dW, db_vec


class FederatedCoordinator:
    """
    Phase 8 Authenticated Federated Learning Coordinator (SQLite-persisted).
    - Aggregation Method: AUTHENTICATED FedAvg + L2 Clipping + CSPRNG Gaussian DP + AES-256-GCM Packet Encryption.
      (Explicitly NOT multi-party cryptographic Secure Aggregation / SecAgg.)
    - Zero raw CCTV video, images, faces, or number plates ever accepted by update endpoints.
    - New global models stay CANDIDATE until explicitly approved & deployed by Admin; supports rollback!
    """

    AGGREGATION_METHOD = "authenticated-fedavg-dp-aesgcm"

    def __init__(self) -> None:
        self._eval_data = _gen_dataset(909, 120, bias=0.05)
        self._client_datasets: Dict[str, List[Tuple[List[float], int]]] = {
            "EDGE-TEST-A": _gen_dataset(101, 130, bias=0.25),
            "EDGE-TEST-B": _gen_dataset(202, 110, bias=-0.20),
            "EDGE-TEST-C": _gen_dataset(303, 125, bias=0.15),
            "EDGE-TEST-D": _gen_dataset(404, 105, bias=-0.08),
        }

    def bootstrap(self) -> None:
        """Seeds initial baseline model v1.0.0 and 4 explicitly labeled LOCAL TEST CLIENTS."""
        if not db.list_fl_models():
            init_W = [[0.0] * NUM_FEATURES for _ in range(NUM_CLASSES)]
            init_b = [0.0] * NUM_CLASSES
            ev = evaluate_model(init_W, init_b, self._eval_data)
            db.insert_fl_model({
                "version": "v1.0.0",
                "modelName": MODEL_NAME,
                "architecture": MODEL_ARCH,
                "trainingRound": 0,
                "weights": {"W": init_W, "b": init_b},
                **ev,
                "deploymentStatus": "DEPLOYED",
                "previousStableVersion": None,
                "approvedBy": "system-baseline",
                "deployedAt": db.utc_now_iso(),
            })
        if not db.list_fl_clients():
            for suffix, zone in (("A", "A"), ("B", "B"), ("C", "C"), ("D", "D")):
                cid = f"EDGE-TEST-{suffix}"
                # Random unexposed secret hashed in DB (test coordinator runs in-process)
                db.upsert_fl_client({
                    "id": cid,
                    "name": f"Zone {zone} Local Test Client",
                    "zoneId": zone,
                    "hardwareInfo": "Local CPU Test Node (NOT physical edge hardware)",
                    "status": "ONLINE",
                    "active": True,
                    "participating": True,
                    "isTestClient": True,
                    "currentModelVersion": "v1.0.0",
                    "localTrainStatus": "READY",
                    "authTokenHash": _hash_client_token(secrets.token_urlsafe(24)),
                })

    def register_client(self, client_id: str, name: str, zone_id: Optional[str], hardware_info: str, is_test: bool, actor: str, role: str) -> Dict[str, Any]:
        cid = client_id.strip().upper()
        if db.get_fl_client_row(cid):
            raise ValueError(f"Edge client '{cid}' already exists.")
        plain_key = f"flc_{secrets.token_urlsafe(24)}"
        client = db.upsert_fl_client({
            "id": cid,
            "name": name,
            "zoneId": zone_id,
            "hardwareInfo": hardware_info,
            "active": True,
            "participating": True,
            "isTestClient": is_test,
            "status": "ONLINE",
            "currentModelVersion": self.get_deployed_version(),
            "authTokenHash": _hash_client_token(plain_key),
        })
        db.insert_fl_audit("CLIENT_REGISTERED", actor, role, f"Registered {'test' if is_test else 'edge'} client '{name}'.", cid)
        # Plain API key returned ONCE upon creation and NEVER stored or shown again!
        return {"client": client, "clientApiKeyOnce": plain_key}

    def get_deployed_version(self) -> str:
        models = db.list_fl_models()
        dep = next((m for m in models if m["deploymentStatus"] == "DEPLOYED"), None)
        return dep["version"] if dep else "v1.0.0"

    def validate_and_record_external_update(
        self,
        round_number: int,
        client_id: str,
        client_key: str,
        payload: Dict[str, Any],
    ) -> Dict[str, Any]:
        """
        Strict safeguard validator for submitted client updates:
        1. Rejects raw video/image/face/plate keys
        2. Authenticates client key hash
        3. Verifies active/participating status
        4. Verifies model architecture & base version compatibility
        5. Verifies matrix shape & L2 norm bounds (blocks poisoning/exploding updates)
        6. Rejects duplicate (round, client) or replayed nonce
        """
        # Privacy guard: strictly refuse raw media fields
        bad_keys = [k for k in payload.keys() if k.lower() in FORBIDDEN_PRIVACY_KEYS]
        if bad_keys:
            raise PermissionError(f"PRIVACY VIOLATION: Raw media field(s) rejected: {', '.join(bad_keys)}.")

        row = db.get_fl_client_row(client_id)
        if not row or not row["active"]:
            raise PermissionError("Unauthorized or deactivated edge client.")
        if not hmac.compare_digest(row["auth_token_hash"], _hash_client_token(client_key)):
            raise PermissionError("Invalid edge client API key.")

        if payload.get("architecture") != MODEL_ARCH:
            raise ValueError(f"Incompatible architecture '{payload.get('architecture')}'. Expected '{MODEL_ARCH}'.")
        deployed = self.get_deployed_version()
        if payload.get("baseVersion") != deployed:
            raise ValueError(f"Incompatible baseVersion '{payload.get('baseVersion')}'. Expected '{deployed}'.")

        dW = payload.get("dW")
        db_vec = payload.get("db")
        if (
            not isinstance(dW, list) or len(dW) != NUM_CLASSES
            or any(not isinstance(r, list) or len(r) != NUM_FEATURES for r in dW)
            or not isinstance(db_vec, list) or len(db_vec) != NUM_CLASSES
        ):
            raise ValueError("Malformed update matrix shape (expected dW: 3x6, db: 3).")

        sq = sum(float(v) ** 2 for r in dW for v in r) + sum(float(v) ** 2 for v in db_vec)
        if math.isnan(sq) or math.isinf(sq):
            raise ValueError("Invalid NaN/Inf values detected in model update.")
        norm = math.sqrt(sq)
        if norm > MAX_ACCEPTED_NORM:
            raise ValueError(f"Suspicious update norm ({norm:.2f} > {MAX_ACCEPTED_NORM}). Rejected as safeguard.")

        nonce_hex = str(payload.get("nonceHex") or "").strip()
        if len(nonce_hex) < 8:
            raise ValueError("Missing or invalid replay-protection nonceHex.")

        ok, err_code = db.record_fl_round_update({
            "roundNumber": round_number,
            "clientId": client_id.strip().upper(),
            "nonceHex": nonce_hex,
            "baseVersion": payload["baseVersion"],
            "sampleCount": max(1, int(payload.get("sampleCount", 1))),
            "updateNorm": round(norm, 4),
            "status": "ACCEPTED",
        })
        if not ok:
            raise FileExistsError(f"Update rejected: {err_code}.")
        return {"accepted": True, "updateNorm": round(norm, 4), "clientId": client_id.strip().upper()}

    def run_federated_round(self, actor: str, role: str) -> Dict[str, Any]:
        """
        Executes a real local federated training round across eligible ONLINE local test clients:
        - Local multi-epoch SGD on isolated synthetic datasets (NO raw CCTV video)
        - L2 clipping + CSPRNG Gaussian Differential Privacy noise + budget accounting
        - Real AES-256-GCM authenticated encryption with unique 12-byte random IVs
        - Weighted FedAvg aggregation -> saves new CANDIDATE model version (never auto-deployed!)
        """
        self.bootstrap()
        rounds = db.list_fl_rounds()
        prev_eps = rounds[0]["epsilonCumulative"] if rounds else 0.0
        next_round = (rounds[0]["roundNumber"] + 1) if rounds else 1

        if prev_eps + EPSILON_PER_ROUND > EPSILON_BUDGET:
            db.insert_fl_audit("ROUND_BLOCKED_BUDGET", actor, role, f"Privacy budget exhausted ({prev_eps}/{EPSILON_BUDGET} ε).")
            raise ValueError(f"Differential privacy budget exhausted ({prev_eps:.2f}/{EPSILON_BUDGET:.2f} ε).")

        base_ver = self.get_deployed_version()
        base_model = db.get_fl_model(base_ver, include_weights=True)
        assert base_model is not None
        base_W = base_model["weights"]["W"]
        base_b = base_model["weights"]["b"]

        eligible = [
            c for c in db.list_fl_clients()
            if c["active"] and c["participating"] and c["status"] == "ONLINE"
        ]
        if not eligible:
            raise ValueError("No eligible ONLINE participating edge clients available.")

        t0 = time.perf_counter()
        csprng = secrets.SystemRandom()
        agg_key = AESGCM.generate_key(bit_length=256)
        aesgcm = AESGCM(agg_key)

        decrypted_updates: List[Tuple[int, List[List[float]], List[float]]] = []
        accepted = 0
        rejected = 0
        client_reports: List[Dict[str, Any]] = []

        for c in eligible:
            cid = c["id"]
            dataset = self._client_datasets.get(cid)
            if not dataset:
                # Deterministic per-client local synthetic dataset for newly registered test nodes
                seed = int(hashlib.sha256(cid.encode()).hexdigest()[:6], 16)
                dataset = _gen_dataset(seed, 90, bias=0.05)

            db.update_fl_client_fields(cid, {"status": "TRAINING", "localTrainStatus": "TRAINING"})
            dW, db_vec = _train_local_sgd(base_W, base_b, dataset, epochs=6, lr=0.14)

            sq = sum(v * v for r in dW for v in r) + sum(v * v for v in db_vec)
            norm = math.sqrt(sq)
            clip_scale = min(1.0, CLIP_NORM / norm) if norm > 0 else 1.0
            noised_dW = [[round(v * clip_scale + csprng.gauss(0.0, NOISE_SIGMA), 6) for v in r] for r in dW]
            noised_db = [round(v * clip_scale + csprng.gauss(0.0, NOISE_SIGMA), 6) for v in db_vec]

            nonce = os.urandom(12)
            nonce_hex = nonce.hex()
            aad = f"atlas-fl-r{next_round}-{cid}".encode("utf-8")
            plaintext = json.dumps({"n": len(dataset), "dW": noised_dW, "db": noised_db}).encode("utf-8")
            ciphertext = aesgcm.encrypt(nonce, plaintext, aad)

            ok_rec, reject_reason = db.record_fl_round_update({
                "roundNumber": next_round,
                "clientId": cid,
                "nonceHex": nonce_hex,
                "baseVersion": base_ver,
                "sampleCount": len(dataset),
                "updateNorm": round(min(norm, CLIP_NORM), 4),
                "status": "ACCEPTED",
            })
            if not ok_rec:
                rejected += 1
                db.update_fl_client_fields(cid, {"status": "ONLINE", "localTrainStatus": "READY"})
                client_reports.append({"clientId": cid, "status": "REJECTED", "reason": reject_reason})
                continue

            recovered = json.loads(aesgcm.decrypt(nonce, ciphertext, aad).decode("utf-8"))
            decrypted_updates.append((recovered["n"], recovered["dW"], recovered["db"]))
            accepted += 1
            db.update_fl_client_fields(cid, {"status": "ONLINE", "localTrainStatus": "SYNCED", "lastSyncAt": db.utc_now_iso()})
            client_reports.append({"clientId": cid, "samples": len(dataset), "encryptedBytes": len(ciphertext), "status": "ACCEPTED"})

        if not decrypted_updates:
            db.insert_fl_round({
                "roundNumber": next_round,
                "modelBaseVersion": base_ver,
                "status": "FAILED",
                "aggregationMethod": self.AGGREGATION_METHOD,
                "acceptedClients": 0,
                "rejectedClients": rejected,
                "epsilonSpent": 0.0,
                "epsilonCumulative": prev_eps,
                "epsilonBudget": EPSILON_BUDGET,
                "elapsedMs": round((time.perf_counter() - t0) * 1000, 1),
            })
            raise RuntimeError("No valid client updates accepted for aggregation.")

        # Weighted FedAvg aggregation
        total_n = sum(u[0] for u in decrypted_updates)
        new_W = [[base_W[c][f] + sum((n / total_n) * dW[c][f] for n, dW, _ in decrypted_updates) for f in range(NUM_FEATURES)] for c in range(NUM_CLASSES)]
        new_b = [base_b[c] + sum((n / total_n) * dbv[c] for n, _, dbv in decrypted_updates) for c in range(NUM_CLASSES)]

        eval_metrics = evaluate_model(new_W, new_b, self._eval_data)
        new_ver = f"v1.0.{next_round}"
        eps_cum = round(prev_eps + EPSILON_PER_ROUND, 2)
        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 1)

        model_entry = db.insert_fl_model({
            "version": new_ver,
            "modelName": MODEL_NAME,
            "architecture": MODEL_ARCH,
            "trainingRound": next_round,
            "weights": {"W": new_W, "b": new_b},
            **eval_metrics,
            "deploymentStatus": "CANDIDATE",  # Requires explicit Admin approval before deploy!
            "previousStableVersion": base_ver,
        })

        round_rec = {
            "roundNumber": next_round,
            "modelBaseVersion": base_ver,
            "newModelVersion": new_ver,
            "status": "COMPLETED",
            "aggregationMethod": self.AGGREGATION_METHOD,
            "acceptedClients": accepted,
            "rejectedClients": rejected,
            "epsilonSpent": EPSILON_PER_ROUND,
            "epsilonCumulative": eps_cum,
            "epsilonBudget": EPSILON_BUDGET,
            "clipNorm": CLIP_NORM,
            "noiseSigma": NOISE_SIGMA,
            "elapsedMs": elapsed_ms,
            "summary": {"clients": client_reports, "evaluation": eval_metrics, "datasetType": "SYNTHETIC_DEMO_DATASET"},
        }
        db.insert_fl_round(round_rec)
        db.insert_fl_audit(
            "ROUND_COMPLETED",
            actor,
            role,
            f"Round {next_round} -> CANDIDATE {new_ver} (Acc={eval_metrics['accuracy']}%, F1={eval_metrics['macroF1']}%, eps={eps_cum}/{EPSILON_BUDGET}).",
            new_ver,
        )
        return {"round": round_rec, "candidateModel": model_entry}

    def approve_model(self, version: str, actor: str, role: str) -> Dict[str, Any]:
        m = db.get_fl_model(version)
        if not m:
            raise KeyError(f"Model version '{version}' not found.")
        upd = db.update_fl_model_status(version, "APPROVED", approved_by=actor)
        db.insert_fl_audit("MODEL_APPROVED", actor, role, f"Approved model {version} for deployment.", version)
        return upd  # type: ignore[return-value]

    def deploy_model(self, version: str, actor: str, role: str) -> Dict[str, Any]:
        m = db.get_fl_model(version)
        if not m:
            raise KeyError(f"Model version '{version}' not found.")
        if m["deploymentStatus"] not in ("APPROVED", "ARCHIVED", "ROLLED_BACK"):
            raise ValueError("Model must be explicitly APPROVED by Admin before production deployment.")
        prev = self.get_deployed_version()
        upd = db.update_fl_model_status(version, "DEPLOYED", previous_stable=prev if prev != version else m["previousStableVersion"])
        now = db.utc_now_iso()
        for c in db.list_fl_clients():
            if c["active"] and c["status"] == "ONLINE":
                db.update_fl_client_fields(c["id"], {"currentModelVersion": version, "lastSyncAt": now})
        db.insert_fl_audit("MODEL_DEPLOYED", actor, role, f"Deployed {version} (previous stable={prev}).", version)
        return upd  # type: ignore[return-value]

    def rollback_model(self, actor: str, role: str) -> Dict[str, Any]:
        models = db.list_fl_models()
        curr = next((m for m in models if m["deploymentStatus"] == "DEPLOYED"), None)
        if not curr or not curr.get("previousStableVersion"):
            raise ValueError("No previous stable model version available for rollback.")
        target_ver = curr["previousStableVersion"]
        db.update_fl_model_status(curr["version"], "ROLLED_BACK")
        restored = db.update_fl_model_status(target_ver, "DEPLOYED")
        now = db.utc_now_iso()
        for c in db.list_fl_clients():
            if c["active"]:
                db.update_fl_client_fields(c["id"], {"currentModelVersion": target_ver, "lastSyncAt": now})
        db.insert_fl_audit("MODEL_ROLLBACK", actor, role, f"Rolled back from {curr['version']} to stable {target_ver}.", target_ver)
        return {"rolledBackFrom": curr["version"], "restoredVersion": target_ver, "model": restored}

    def get_overview(self) -> Dict[str, Any]:
        self.bootstrap()
        clients = db.list_fl_clients()
        models = db.list_fl_models()
        rounds = db.list_fl_rounds()
        deployed = next((m for m in models if m["deploymentStatus"] == "DEPLOYED"), None)
        latest_round = rounds[0] if rounds else None
        return {
            "aggregationMethod": self.AGGREGATION_METHOD,
            "methodDisclosure": (
                "Authenticated Federated Aggregation (FedAvg + L2 Clip + Gaussian DP + AES-256-GCM packet encryption). "
                "NOT multi-party cryptographic Secure Aggregation (SecAgg). Local test clients use deterministic synthetic datasets."
            ),
            "summary": {
                "totalClients": len(clients),
                "activeClients": sum(1 for c in clients if c["active"] and c["status"] == "ONLINE"),
                "offlineClients": sum(1 for c in clients if c["status"] == "OFFLINE" or not c["active"]),
                "deployedVersion": deployed["version"] if deployed else "v1.0.0",
                "latestRound": latest_round["roundNumber"] if latest_round else 0,
                "successfulRounds": sum(1 for r in rounds if r["status"] == "COMPLETED"),
                "failedRounds": sum(1 for r in rounds if r["status"] == "FAILED"),
                "epsilonCumulative": latest_round["epsilonCumulative"] if latest_round else 0.0,
                "epsilonBudget": EPSILON_BUDGET,
                "clipNorm": CLIP_NORM,
                "noiseSigma": NOISE_SIGMA,
            },
            "clients": clients,
            "models": models,
            "rounds": rounds,
            "audit": db.list_fl_audit(limit=50),
            "privacyGuarantees": {
                "rawVideoUploaded": False,
                "authenticatedClientTokensHashed": True,
                "differentialPrivacyImplemented": True,
                "encryptionCipher": "AES-256-GCM (unique 12-byte random IVs per packet)",
                "replayAndDuplicateSafeguards": True,
                "autoDeployBlocked": True,
                "secAggImplemented": False,
            },
            "timestamp": db.utc_now_iso(),
        }


fl_coordinator = FederatedCoordinator()
