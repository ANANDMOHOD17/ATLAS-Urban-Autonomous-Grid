from __future__ import annotations

import base64
import json
import math
import os
import random
import secrets
import time
from collections import deque
from datetime import datetime, timezone
from typing import Deque, Dict, List, Literal, Optional, Tuple

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

RoleId = Literal["zone-a", "zone-b", "zone-c", "zone-d", "central-admin"]
ZoneId = Literal["A", "B", "C", "D"]

VALID_ROLES: Tuple[RoleId, ...] = ("zone-a", "zone-b", "zone-c", "zone-d", "central-admin")
ZONE_MAP: Dict[str, ZoneId] = {"zone-a": "A", "zone-b": "B", "zone-c": "C", "zone-d": "D"}


def _now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def normalize_role(raw: Optional[str]) -> RoleId:
    r = (raw or "central-admin").strip().lower()
    return r if r in VALID_ROLES else "central-admin"  # type: ignore[return-value]


# ============================================================================
# 1. PRIVACY AUDIT & ROLE-BASED ACCESS GUARD
# ============================================================================
class PrivacyAuditService:
    def __init__(self) -> None:
        self.logs: Deque[Dict] = deque(maxlen=150)
        self._seq = 1

    def record(
        self,
        role: str,
        resource: str,
        zone: str,
        decision: Literal["ALLOWED", "BLOCKED"],
        reason: str,
    ) -> Dict:
        self._seq += 1
        entry = {
            "id": f"AUD-{self._seq:04d}",
            "timestamp": _now_iso(),
            "role": role,
            "resource": resource,
            "zone": zone,
            "decision": decision,
            "reason": reason,
            "requestRef": secrets.token_hex(4),
        }
        self.logs.appendleft(entry)
        return entry

    def query(
        self,
        role: Optional[str] = None,
        zone: Optional[str] = None,
        decision: Optional[str] = None,
        resource: Optional[str] = None,
    ) -> List[Dict]:
        items = list(self.logs)
        if role and role != "all":
            items = [i for i in items if i["role"] == role]
        if zone and zone != "all":
            items = [i for i in items if i["zone"] == zone]
        if decision and decision != "all":
            items = [i for i in items if i["decision"] == decision]
        if resource and resource != "all":
            items = [i for i in items if resource.lower() in i["resource"].lower()]
        return items


# ============================================================================
# 2. SMART GRID SERVICE (Fictional Simulated Transformers & Meters)
# ============================================================================
class SmartGridService:
    """
    Simulated Smart Grid linked directly to live Step 5 Grid Surge flags.
    ALL subscriber identities, meters and transformers are strictly fictional.
    """

    def __init__(self) -> None:
        self.base_transformers = [
            {"id": "TX-A1", "zone": "A", "baseLoadKw": 640, "capacityKw": 900, "nominalV": 230.0},
            {"id": "TX-A2", "zone": "A", "baseLoadKw": 580, "capacityKw": 850, "nominalV": 230.0},
            {"id": "TX-B1", "zone": "B", "baseLoadKw": 410, "capacityKw": 750, "nominalV": 230.0},
            {"id": "TX-C1", "zone": "C", "baseLoadKw": 690, "capacityKw": 900, "nominalV": 230.0},
            {"id": "TX-C2", "zone": "C", "baseLoadKw": 520, "capacityKw": 800, "nominalV": 230.0},
            {"id": "TX-D1", "zone": "D", "baseLoadKw": 460, "capacityKw": 850, "nominalV": 230.0},
        ]
        # STRICTLY FICTIONAL SUBSCRIBER RECORDS
        self.raw_meters = [
            {"zone": "A", "meterId": "MTR-A-101", "subscriber": "Skyline Office Co (Fictional)", "baseKw": 82.4},
            {"zone": "A", "meterId": "MTR-A-102", "subscriber": "Atlas Atrium Retail (Fictional)", "baseKw": 64.1},
            {"zone": "A", "meterId": "MTR-A-103", "subscriber": "Meridian Suites (Fictional)", "baseKw": 49.8},
            {"zone": "B", "meterId": "MTR-B-201", "subscriber": "Greenview Apt 12A (Fictional)", "baseKw": 18.6},
            {"zone": "B", "meterId": "MTR-B-202", "subscriber": "Greenview Terrace 4B (Fictional)", "baseKw": 22.3},
            {"zone": "B", "meterId": "MTR-B-203", "subscriber": "Parkview Residence (Fictional)", "baseKw": 14.9},
            {"zone": "C", "meterId": "MTR-C-301", "subscriber": "Orbit Logistics Bay (Fictional)", "baseKw": 112.5},
            {"zone": "C", "meterId": "MTR-C-302", "subscriber": "Nova Tech Campus (Fictional)", "baseKw": 96.0},
            {"zone": "C", "meterId": "MTR-C-303", "subscriber": "Zone C Yard Depot (Fictional)", "baseKw": 74.2},
            {"zone": "D", "meterId": "MTR-D-401", "subscriber": "ATLAS Hospital Main (Fictional)", "baseKw": 148.0},
            {"zone": "D", "meterId": "MTR-D-402", "subscriber": "Civic Hall Annex (Fictional)", "baseKw": 42.7},
            {"zone": "D", "meterId": "MTR-D-403", "subscriber": "Metro Precinct 04 (Fictional)", "baseKw": 38.5},
        ]
        self.load_history: Deque[Dict] = deque(maxlen=36)

    def _surge_mult(self, zone: str, surges: Dict[str, bool]) -> float:
        return 1.38 if surges.get(zone, False) else 1.0

    def get_transformers(self, surges: Dict[str, bool], hour: float) -> List[Dict]:
        hour_scale = 0.85 + 0.18 * math.exp(-((hour - 19.0) / 4.2) ** 2)
        out = []
        ts = _now_iso()
        for t in self.base_transformers:
            load = round(t["baseLoadKw"] * hour_scale * self._surge_mult(t["zone"], surges), 1)
            pct = round((load / t["capacityKw"]) * 100.0, 1)
            status = "FAULT" if pct > 92 else "WARNING" if pct >= 78 else "NORMAL"
            voltage = round(t["nominalV"] - (max(0.0, pct - 60) * 0.28), 1)
            out.append({
                "id": t["id"],
                "zone": t["zone"],
                "loadKw": load,
                "capacityKw": t["capacityKw"],
                "loadPct": pct,
                "voltageV": voltage,
                "status": status,
                "lastUpdate": ts,
                "dataType": "SIMULATION MODEL",
            })
        return out

    def get_meters_for_role(
        self,
        role: RoleId,
        surges: Dict[str, bool],
        audit: PrivacyAuditService,
    ) -> Dict:
        if role == "central-admin":
            audit.record(
                role,
                "smart_grid.raw_meters",
                "ALL",
                "BLOCKED",
                "Central Admin restricted to aggregated data only; raw subscriber records withheld.",
            )
            return {
                "role": role,
                "privacyNotice": "CENTRAL ADMIN — AGGREGATED DATA ONLY",
                "dataType": "FICTIONAL SIMULATED DATA",
                "rows": [],
                "redactedCount": len(self.raw_meters),
                "summaryByZone": {
                    z: {
                        "meterCount": sum(1 for m in self.raw_meters if m["zone"] == z),
                        "aggregateLoadKw": round(
                            sum(m["baseKw"] * self._surge_mult(z, surges) for m in self.raw_meters if m["zone"] == z),
                            1,
                        ),
                    }
                    for z in ("A", "B", "C", "D")
                },
            }

        allowed_zone = ZONE_MAP[role]
        rows = []
        redacted = 0
        for m in self.raw_meters:
            if m["zone"] == allowed_zone:
                load = round(m["baseKw"] * self._surge_mult(m["zone"], surges), 1)
                voltage = round(230.0 - (4.2 if surges.get(m["zone"]) else 0.6), 1)
                status = "SURGE" if surges.get(m["zone"]) else "NORMAL"
                rows.append({
                    "zone": m["zone"],
                    "meterId": m["meterId"],
                    "subscriber": m["subscriber"],
                    "loadKw": load,
                    "voltageV": voltage,
                    "status": status,
                    "redacted": False,
                })
            else:
                redacted += 1
                rows.append({
                    "zone": m["zone"],
                    "meterId": "REDACTED",
                    "subscriber": "REDACTED // ON-DEVICE ONLY",
                    "loadKw": None,
                    "voltageV": None,
                    "status": "REDACTED",
                    "redacted": True,
                })

        audit.record(
            role,
            "smart_grid.meters",
            allowed_zone,
            "ALLOWED",
            f"Returned authorized Zone {allowed_zone} fictional meters; {redacted} cross-zone rows redacted server-side.",
        )
        return {
            "role": role,
            "privacyNotice": f"ZONE {allowed_zone} AUTHORIZED — OTHER ZONES REDACTED SERVER-SIDE",
            "dataType": "FICTIONAL SIMULATED DATA",
            "rows": rows,
            "redactedCount": redacted,
        }

    def get_summary(self, surges: Dict[str, bool], hour: float) -> Dict:
        tx = self.get_transformers(surges, hour)
        total_load = round(sum(t["loadKw"] for t in tx), 1)
        total_cap = round(sum(t["capacityKw"] for t in tx), 1)
        warnings = sum(1 for t in tx if t["status"] == "WARNING")
        faults = sum(1 for t in tx if t["status"] == "FAULT")
        zone_loads = {
            z: round(sum(t["loadKw"] for t in tx if t["zone"] == z), 1)
            for z in ("A", "B", "C", "D")
        }
        point = {
            "time": datetime.now().strftime("%H:%M:%S"),
            "totalKw": total_load,
            "capacityKw": total_cap,
            "warnings": warnings,
            "faults": faults,
            **zone_loads,
        }
        self.load_history.append(point)
        return {
            "dataType": "SIMULATION MODEL · FICTIONAL DATA",
            "totalLoadKw": total_load,
            "totalCapacityKw": total_cap,
            "loadPct": round((total_load / total_cap) * 100, 1),
            "transformerCount": len(tx),
            "warningCount": warnings,
            "faultCount": faults,
            "zoneLoadsKw": zone_loads,
            "activeSurges": [z for z, v in surges.items() if v],
        }


# ============================================================================
# 3. REAL 4-ZONE FEDERATED AI ENGINE (SGD + DP Noise + AES-256-GCM + FedAvg)
# ============================================================================
class FederatedLearningService:
    """
    Genuine, lightweight 4-zone Federated Learning demonstration:
    - Model: 3-class Softmax Linear Classifier (6 features -> 3 congestion classes)
    - Stage 1: Local SGD training on strictly isolated per-zone synthetic datasets
    - Stage 2: L2-norm update clipping + cryptographically seeded Gaussian DP noise + budget accounting
    - Stage 3: REAL AES-256-GCM authenticated encryption with unique 12-byte random IV per client packet
    - Stage 4: Sample-count-weighted Federated Averaging (FedAvg) + real held-out evaluation!
    """

    NUM_FEATURES = 6
    NUM_CLASSES = 3
    CLIP_NORM = 1.6
    NOISE_SIGMA = 0.045
    EPSILON_PER_ROUND = 0.65
    EPSILON_BUDGET = 6.5

    def __init__(self) -> None:
        self.round_number = 0
        self.model_version = "v1.0.0"
        self.epsilon_spent = 0.0
        self.last_sync: Optional[str] = None
        self.rounds_history: List[Dict] = []

        # Initialize deterministic small global weights (3 classes x 6 features) + biases
        self.weights: List[List[float]] = [[0.0] * self.NUM_FEATURES for _ in range(self.NUM_CLASSES)]
        self.bias: List[float] = [0.0] * self.NUM_CLASSES

        # Generate deterministic isolated local datasets per zone + held-out eval set
        self.zone_data: Dict[ZoneId, List[Tuple[List[float], int]]] = {
            "A": self._generate_dataset(101, 130, bias_cong=0.25),
            "B": self._generate_dataset(202, 110, bias_cong=-0.2),
            "C": self._generate_dataset(303, 125, bias_cong=0.15),
            "D": self._generate_dataset(404, 105, bias_cong=-0.08),
        }
        self.eval_data: List[Tuple[List[float], int]] = self._generate_dataset(909, 120, bias_cong=0.05)

        # Evaluate untrained baseline model honestly
        self.global_accuracy = self._evaluate(self.weights, self.bias, self.eval_data)
        self.zone_stats: Dict[ZoneId, Dict] = {
            z: {
                "zone": z,
                "status": "READY",
                "sampleCount": len(self.zone_data[z]),
                "localAccuracy": self._evaluate(self.weights, self.bias, self.zone_data[z]),
                "lastRound": 0,
            }
            for z in ("A", "B", "C", "D")
        }

    def _generate_dataset(self, seed: int, count: int, bias_cong: float) -> List[Tuple[List[float], int]]:
        rng = random.Random(seed)
        rows: List[Tuple[List[float], int]] = []
        for _ in range(count):
            veh = rng.uniform(0.0, 1.0)
            spd = max(0.0, min(1.0, 1.0 - veh * 0.68 + rng.uniform(-0.18, 0.18)))
            queue = max(0.0, min(1.0, veh * 0.72 + rng.uniform(-0.15, 0.2)))
            density = max(0.0, min(1.0, 0.5 * veh + 0.5 * queue + rng.uniform(-0.1, 0.1)))
            wait = max(0.0, min(1.0, queue * 0.8 + rng.uniform(-0.12, 0.15)))
            hour = rng.uniform(0.0, 1.0)
            # True synthetic score defining LOW (0), MEDIUM (1), HIGH (2)
            score = 0.36 * veh + 0.34 * queue + 0.25 * density - 0.32 * spd + 0.18 * wait + bias_cong + rng.uniform(-0.08, 0.08)
            label = 0 if score < 0.32 else 1 if score < 0.66 else 2
            rows.append(([veh, spd, queue, density, wait, hour], label))
        return rows

    @staticmethod
    def _softmax(logits: List[float]) -> List[float]:
        m = max(logits)
        exps = [math.exp(x - m) for x in logits]
        s = sum(exps)
        return [e / s for e in exps]

    def _evaluate(self, W: List[List[float]], b: List[float], data: List[Tuple[List[float], int]]) -> float:
        if not data:
            return 0.0
        correct = 0
        for x, y in data:
            logits = [sum(W[c][f] * x[f] for f in range(self.NUM_FEATURES)) + b[c] for c in range(self.NUM_CLASSES)]
            pred = max(range(self.NUM_CLASSES), key=lambda c: logits[c])
            if pred == y:
                correct += 1
        return round((correct / len(data)) * 100.0, 1)

    def _train_local(self, data: List[Tuple[List[float], int]], epochs: int = 8, lr: float = 0.18) -> Tuple[List[List[float]], List[float]]:
        W = [row[:] for row in self.weights]
        b = self.bias[:]
        for _ in range(epochs):
            for x, y in data:
                logits = [sum(W[c][f] * x[f] for f in range(self.NUM_FEATURES)) + b[c] for c in range(self.NUM_CLASSES)]
                probs = self._softmax(logits)
                for c in range(self.NUM_CLASSES):
                    err = probs[c] - (1.0 if c == y else 0.0)
                    for f in range(self.NUM_FEATURES):
                        W[c][f] -= lr * err * x[f]
                    b[c] -= lr * err
        dW = [[W[c][f] - self.weights[c][f] for f in range(self.NUM_FEATURES)] for c in range(self.NUM_CLASSES)]
        db = [b[c] - self.bias[c] for c in range(self.NUM_CLASSES)]
        return dW, db

    def run_round(self) -> Dict:
        if self.epsilon_spent + self.EPSILON_PER_ROUND > self.EPSILON_BUDGET:
            return {
                "ok": False,
                "error": "Simulated differential privacy budget exhausted.",
                "epsilonSpent": round(self.epsilon_spent, 2),
                "epsilonBudget": self.EPSILON_BUDGET,
            }

        t_start = time.perf_counter()
        self.round_number += 1
        csprng = secrets.SystemRandom()

        # Ephemeral AES-256-GCM key within trusted backend aggregation boundary
        # (never returned in API responses or logged!)
        agg_key = AESGCM.generate_key(bit_length=256)
        aesgcm = AESGCM(agg_key)
        seen_nonces = set()

        decrypted_updates: List[Tuple[int, List[List[float]], List[float]]] = []
        client_reports: List[Dict] = []
        failed_clients = 0

        for z in ("A", "B", "C", "D"):
            data = self.zone_data[z]
            # Stage 1: LOCAL TRAINING
            dW, db = self._train_local(data, epochs=6, lr=0.14)

            # Stage 2: L2 Clipping + CSPRNG Gaussian DP Noise
            flat_sq = sum(v * v for row in dW for v in row) + sum(v * v for v in db)
            norm = math.sqrt(flat_sq)
            clip_scale = min(1.0, self.CLIP_NORM / norm) if norm > 0 else 1.0
            noised_dW = [
                [round(v * clip_scale + csprng.gauss(0.0, self.NOISE_SIGMA), 6) for v in row]
                for row in dW
            ]
            noised_db = [round(v * clip_scale + csprng.gauss(0.0, self.NOISE_SIGMA), 6) for v in db]

            # Stage 3: REAL AES-256-GCM ENCRYPTION with unique 12-byte random IV
            nonce = os.urandom(12)
            assert nonce not in seen_nonces
            seen_nonces.add(nonce)
            plaintext = json.dumps({"zone": z, "n": len(data), "dW": noised_dW, "db": noised_db}).encode("utf-8")
            aad = f"atlas-fed-r{self.round_number}-{z}".encode("utf-8")
            ciphertext = aesgcm.encrypt(nonce, plaintext, aad)

            # Authenticated decryption inside trusted aggregation boundary
            try:
                recovered = json.loads(aesgcm.decrypt(nonce, ciphertext, aad).decode("utf-8"))
                decrypted_updates.append((recovered["n"], recovered["dW"], recovered["db"]))
                client_reports.append({
                    "zone": z,
                    "samples": len(data),
                    "encryptedBytes": len(ciphertext),
                    "ivUnique": True,
                    "cipher": "AES-256-GCM",
                    "status": "SYNCHRONIZED",
                })
            except Exception:
                failed_clients += 1
                client_reports.append({"zone": z, "status": "FAILED"})

        # Stage 4: Sample-count-weighted FedAvg aggregation
        total_n = sum(u[0] for u in decrypted_updates)
        if total_n > 0:
            for c in range(self.NUM_CLASSES):
                for f in range(self.NUM_FEATURES):
                    self.weights[c][f] += sum((n / total_n) * dW[c][f] for n, dW, _ in decrypted_updates)
                self.bias[c] += sum((n / total_n) * db[c] for n, _, db in decrypted_updates)

        self.epsilon_spent = round(self.epsilon_spent + self.EPSILON_PER_ROUND, 2)
        self.model_version = f"v1.0.{self.round_number}"
        self.last_sync = _now_iso()
        self.global_accuracy = self._evaluate(self.weights, self.bias, self.eval_data)

        for z in ("A", "B", "C", "D"):
            self.zone_stats[z]["localAccuracy"] = self._evaluate(self.weights, self.bias, self.zone_data[z])
            self.zone_stats[z]["lastRound"] = self.round_number
            self.zone_stats[z]["status"] = "SYNCHRONIZED"

        elapsed_ms = round((time.perf_counter() - t_start) * 1000, 1)
        record = {
            "ok": True,
            "roundNumber": self.round_number,
            "modelVersion": self.model_version,
            "globalAccuracy": self.global_accuracy,
            "evalSamples": len(self.eval_data),
            "totalTrainSamples": total_n,
            "successfulClients": len(decrypted_updates),
            "failedClients": failed_clients,
            "epsilonSpent": self.epsilon_spent,
            "epsilonRemaining": round(self.EPSILON_BUDGET - self.epsilon_spent, 2),
            "epsilonBudget": self.EPSILON_BUDGET,
            "dpClipNorm": self.CLIP_NORM,
            "dpNoiseSigma": self.NOISE_SIGMA,
            "encryption": "AES-256-GCM",
            "uniqueNoncesVerified": len(seen_nonces) == len(decrypted_updates),
            "elapsedMs": elapsed_ms,
            "timestamp": self.last_sync,
            "clients": client_reports,
            "zoneStats": list(self.zone_stats.values()),
            "disclosure": "Demonstration only — synthetic datasets & simulated privacy accountant, not formal certification.",
        }
        self.rounds_history.append(record)
        return record

    def get_status(self) -> Dict:
        return {
            "roundNumber": self.round_number,
            "modelVersion": self.model_version,
            "globalAccuracy": self.global_accuracy,
            "evalSamples": len(self.eval_data),
            "epsilonSpent": round(self.epsilon_spent, 2),
            "epsilonRemaining": round(self.EPSILON_BUDGET - self.epsilon_spent, 2),
            "epsilonBudget": self.EPSILON_BUDGET,
            "lastSync": self.last_sync,
            "zoneStats": list(self.zone_stats.values()),
            "recentRounds": self.rounds_history[-8:],
            "trustBoundary": "Backend trusted aggregation boundary with ephemeral per-round AES-256-GCM key & unique 12-byte random IVs.",
            "disclosure": "DEMO / SIMULATED — real SGD training, real AES-256-GCM crypto, synthetic traffic datasets.",
        }


# ============================================================================
# 4. EXPLAINABLE AI RECOMMENDATIONS & SAFE COMMAND PARSER
# ============================================================================
class RecommendationService:
    def __init__(self) -> None:
        self.decisions: Dict[str, str] = {}

    def generate(self, total_q: int, surges: Dict[str, bool], tx_warnings: int, signal_mode: str) -> List[Dict]:
        recs = [
            {
                "id": "REC-01",
                "issue": "Arterial Queue Optimization",
                "location": "J1–J4 Signal Network",
                "supportingData": f"Observed total queue: {total_q} vehicles; mode: {signal_mode.upper()}.",
                "recommendedAction": "Keep Adaptive Timing active to extend congested green phases within [15s, 60s].",
                "expectedBenefit": "Reduced stop-and-go idling (simulation estimate).",
                "requiresApproval": False,
                "status": self.decisions.get("REC-01", "pending"),
            },
            {
                "id": "REC-02",
                "issue": "Transformer Load Balancing",
                "location": "Zone A & C Substations",
                "supportingData": f"{tx_warnings} transformer(s) in WARNING/FAULT; active surges: {sum(1 for v in surges.values() if v)}.",
                "recommendedAction": "Shed non-critical decorative plaza lighting while preserving Hospital & signal feeders.",
                "expectedBenefit": "Lower peak transformer stress during surge events.",
                "requiresApproval": True,
                "status": self.decisions.get("REC-02", "pending"),
            },
            {
                "id": "REC-03",
                "issue": "Adaptive Streetlight Dimming",
                "location": "Empty arterial corridors (night)",
                "supportingData": "Empty road segments qualify for standby dimming.",
                "recommendedAction": "Maintain vehicle/pedestrian-triggered adaptive dimming profile.",
                "expectedBenefit": "Lower simulated nighttime lighting draw without reducing safety.",
                "requiresApproval": False,
                "status": self.decisions.get("REC-03", "pending"),
            },
        ]
        return recs

    def decide(self, rec_id: str, action: Literal["approved", "rejected"]) -> Dict:
        self.decisions[rec_id] = action
        return {"id": rec_id, "status": action}


def parse_safe_command(text: str) -> Dict:
    """
    Safe allowlisted natural-language command parser.
    NEVER executes arbitrary code or bypasses role permissions.
    """
    t = text.lower().strip()
    if "reset" in t and ("scenario" in t or "all" in t):
        return {"supported": True, "action": "reset_all", "value": True, "requiresConfirmation": True, "message": "Confirm resetting all active Step 5 scenarios?"}
    if "traffic heatmap" in t or "congestion overlay" in t:
        return {"supported": True, "action": "toggle_layer", "target": "trafficHeatmap", "value": True, "requiresConfirmation": False, "message": "Enabling traffic congestion heatmap."}
    if "night" in t:
        return {"supported": True, "action": "set_day_night", "value": "night", "requiresConfirmation": False, "message": "Switching city to Night mode."}
    if "day" in t:
        return {"supported": True, "action": "set_day_night", "value": "day", "requiresConfirmation": False, "message": "Switching city to Day mode."}
    if "rain" in t:
        return {"supported": True, "action": "set_weather", "value": "rain", "requiresConfirmation": False, "message": "Activating Rain weather simulation."}
    if "fog" in t:
        return {"supported": True, "action": "set_weather", "value": "fog", "requiresConfirmation": False, "message": "Activating Fog weather simulation."}
    if "storm" in t:
        return {"supported": True, "action": "set_weather", "value": "thunderstorm", "requiresConfirmation": False, "message": "Activating Thunderstorm simulation."}
    if "clear" in t and "weather" in t:
        return {"supported": True, "action": "set_weather", "value": "clear", "requiresConfirmation": False, "message": "Switching weather to Clear Sky."}
    if "increase traffic" in t or "rush" in t:
        return {"supported": True, "action": "set_density", "value": "rush", "requiresConfirmation": False, "message": "Setting traffic density to Rush Hour."}
    if "smart grid" in t:
        return {"supported": True, "action": "open_tab", "value": "smart-grid", "requiresConfirmation": False, "message": "Opening Smart Grid Command Center."}
    if "federated" in t:
        return {"supported": True, "action": "open_tab", "value": "federated", "requiresConfirmation": False, "message": "Opening Federated AI panel."}
    if "incident" in t:
        return {"supported": True, "action": "open_tab", "value": "incidents", "requiresConfirmation": False, "message": "Opening Incident Center."}
    if "environment" in t:
        return {"supported": True, "action": "toggle_layer", "target": "envHeatmap", "value": True, "requiresConfirmation": False, "message": "Showing environmental heatmap overlay."}
    for z in ("a", "b", "c", "d"):
        if f"zone {z}" in t:
            return {"supported": True, "action": "focus_zone", "value": z.upper(), "requiresConfirmation": False, "message": f"Focusing camera on Zone {z.upper()}."}
    return {"supported": False, "action": "none", "requiresConfirmation": False, "message": "Command not in safe command registry. Try 'Switch to night mode', 'Activate rain simulation', 'Focus on Zone A', or 'Show Smart Grid'."}
