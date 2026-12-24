from __future__ import annotations

from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Header, status
from pydantic import BaseModel, Field

from ..db import database as db
from ..federated.coordinator import fl_coordinator
from ..security.auth import get_current_user, require_roles

fl_router = APIRouter(prefix="/api/fl", tags=["Phase 8 Federated Learning & Model Registry"])


class RegisterClientRequest(BaseModel):
    id: str = Field(..., min_length=3, max_length=32)
    name: str = Field(..., min_length=2, max_length=100)
    zoneId: Optional[str] = None
    hardwareInfo: str = Field(default="Local CPU Test Node", max_length=120)
    isTestClient: bool = True


class ClientToggleRequest(BaseModel):
    active: Optional[bool] = None
    participating: Optional[bool] = None
    status: Optional[str] = None


class ClientUpdateSubmitRequest(BaseModel):
    roundNumber: int = Field(..., ge=1)
    clientId: str
    architecture: str
    baseVersion: str
    sampleCount: int = Field(..., ge=1)
    nonceHex: str
    dW: List[List[float]]
    db: List[float]


@fl_router.get("/overview")
def get_overview(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return fl_coordinator.get_overview()


@fl_router.get("/clients")
def list_clients(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    fl_coordinator.bootstrap()
    return {"clients": db.list_fl_clients()}


@fl_router.post("/clients", status_code=status.HTTP_201_CREATED)
def register_client(
    body: RegisterClientRequest,
    user: Dict[str, Any] = Depends(require_roles("admin")),
) -> Dict[str, Any]:
    try:
        return fl_coordinator.register_client(
            body.id, body.name, body.zoneId, body.hardwareInfo, body.isTestClient, user["sub"], user["role"]
        )
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


@fl_router.put("/clients/{client_id}")
def update_client(
    client_id: str,
    body: ClientToggleRequest,
    user: Dict[str, Any] = Depends(require_roles("admin")),
) -> Dict[str, Any]:
    upd = db.update_fl_client_fields(client_id, body.model_dump(exclude_unset=True))
    if not upd:
        raise HTTPException(status_code=404, detail=f"Client '{client_id}' not found.")
    db.insert_fl_audit("CLIENT_UPDATED", user["sub"], user["role"], f"Updated client state: {body.model_dump(exclude_unset=True)}.", client_id)
    return {"client": upd}


@fl_router.delete("/clients/{client_id}")
def remove_client(
    client_id: str,
    user: Dict[str, Any] = Depends(require_roles("admin")),
) -> Dict[str, Any]:
    if not db.delete_fl_client(client_id):
        raise HTTPException(status_code=404, detail=f"Client '{client_id}' not found.")
    db.insert_fl_audit("CLIENT_REVOKED", user["sub"], user["role"], "Revoked and removed edge client.", client_id)
    return {"ok": True, "deletedId": client_id}


@fl_router.post("/updates/submit")
def submit_client_update(
    raw_body: Dict[str, Any],
    x_fl_client_key: str = Header(default=""),
) -> Dict[str, Any]:
    """Authenticated edge-client update endpoint with strict raw-media, shape, norm, replay & duplicate safeguards."""
    try:
        return fl_coordinator.validate_and_record_external_update(
            round_number=int(raw_body.get("roundNumber", 1)),
            client_id=str(raw_body.get("clientId", "")),
            client_key=x_fl_client_key,
            payload=raw_body,
        )
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except FileExistsError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@fl_router.post("/rounds/run")
def run_round(user: Dict[str, Any] = Depends(require_roles("admin"))) -> Dict[str, Any]:
    try:
        return fl_coordinator.run_federated_round(user["sub"], user["role"])
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@fl_router.get("/models")
def list_models(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    fl_coordinator.bootstrap()
    return {"models": db.list_fl_models()}


@fl_router.post("/models/{version}/approve")
def approve_model(version: str, user: Dict[str, Any] = Depends(require_roles("admin"))) -> Dict[str, Any]:
    try:
        return {"model": fl_coordinator.approve_model(version, user["sub"], user["role"])}
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@fl_router.post("/models/{version}/deploy")
def deploy_model(version: str, user: Dict[str, Any] = Depends(require_roles("admin"))) -> Dict[str, Any]:
    try:
        return {"model": fl_coordinator.deploy_model(version, user["sub"], user["role"])}
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@fl_router.post("/models/rollback")
def rollback_model(user: Dict[str, Any] = Depends(require_roles("admin"))) -> Dict[str, Any]:
    try:
        return fl_coordinator.rollback_model(user["sub"], user["role"])
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@fl_router.get("/audit")
def list_audit(user: Dict[str, Any] = Depends(require_roles("admin", "auditor"))) -> Dict[str, Any]:
    return {"audit": db.list_fl_audit(limit=120)}
