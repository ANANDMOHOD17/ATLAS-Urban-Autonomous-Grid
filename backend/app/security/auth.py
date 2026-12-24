from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import threading
import time
from pathlib import Path
from typing import Any, Dict, Literal, Optional, Set, Tuple
from urllib.parse import urlsplit, urlunsplit

from cryptography.fernet import Fernet, InvalidToken
from fastapi import Depends, HTTPException, Request, status

RoleName = Literal[
    "admin",
    "security_admin",
    "traffic_admin",
    "ai_engineer",
    "operator",
    "maintenance_engineer",
    "auditor",
    "viewer",
]

DATA_DIR = Path(__file__).resolve().parents[2] / "data"
DATA_DIR.mkdir(parents=True, exist_ok=True)


def _read_or_create_key(env_var: str, filename: str, generator) -> bytes:
    env_val = os.getenv(env_var, "").strip()
    if env_val:
        return env_val.encode("utf-8")
    key_path = DATA_DIR / filename
    if key_path.exists():
        raw = key_path.read_bytes().strip()
        if raw:
            return raw
    new_key = generator()
    key_path.write_bytes(new_key)
    try:
        os.chmod(key_path, 0o600)
    except OSError:
        pass
    return new_key


class SecretVault:
    """Fernet authenticated encryption vault for camera credentials / stream URLs."""

    def __init__(self) -> None:
        key = _read_or_create_key("ATLAS_SECRET_KEY", ".vault.key", Fernet.generate_key)
        self._fernet = Fernet(key)

    def encrypt(self, plaintext: str) -> str:
        return self._fernet.encrypt(plaintext.encode("utf-8")).decode("utf-8")

    def decrypt(self, ciphertext: str) -> str:
        try:
            return self._fernet.decrypt(ciphertext.encode("utf-8")).decode("utf-8")
        except InvalidToken as exc:
            raise ValueError("Unable to decrypt stored camera source reference.") from exc


vault = SecretVault()

_TOKEN_SECRET: bytes = _read_or_create_key(
    "ATLAS_TOKEN_SECRET",
    ".token.key",
    lambda: base64.urlsafe_b64encode(secrets.token_bytes(32)),
)

_REVOKED_JTIS: Set[str] = set()
_REVOKED_LOCK = threading.Lock()


def sanitize_stream_source(raw: Optional[str], camera_type: str) -> Tuple[str, bool]:
    """
    Returns (masked_preview, has_credentials).
    NEVER returns plaintext usernames or passwords for RTSP/HTTP camera URLs.
    """
    if not raw:
        return "", False
    cleaned = raw.strip()
    if camera_type == "usb_webcam":
        return f"webcam://{cleaned}", False
    if camera_type == "demo_camera":
        return "3d-sim://local", False

    try:
        parts = urlsplit(cleaned)
        if parts.scheme.lower() in ("rtsp", "rtsps", "http", "https"):
            has_creds = bool(parts.username or parts.password)
            host = parts.hostname or ""
            port = f":{parts.port}" if parts.port else ""
            auth_mask = "***@" if has_creds else ""
            masked_netloc = f"{auth_mask}{host}{port}"
            # Strip query params that might carry auth tokens (e.g., ?token=...&pass=...)
            masked_query = "***" if parts.query else ""
            masked = urlunsplit((parts.scheme.lower(), masked_netloc, parts.path, masked_query, ""))
            return masked, has_creds
    except Exception:
        pass
    return "***redacted***", True


def scrub_sensitive_text(text: str) -> str:
    """Remove accidental embedded credentials from any error message before logging/returning."""
    import re

    if not text:
        return ""
    # Replace scheme://user:pass@host with scheme://***@host
    scrubbed = re.sub(r"([a-zA-Z][a-zA-Z0-9+.\-]*://)([^/\s@]+@)", r"\1***@", text)
    # Mask password=/token= query params
    scrubbed = re.sub(
        r"(?i)(password|passwd|pwd|token|api_key|secret)=([^&\s]+)",
        r"\1=***",
        scrubbed,
    )
    return scrubbed


def hash_password(password: str, salt_hex: Optional[str] = None) -> Tuple[str, str]:
    salt = bytes.fromhex(salt_hex) if salt_hex else secrets.token_bytes(16)
    digest = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=2**14,
        r=8,
        p=1,
        dklen=32,
    )
    return salt.hex(), digest.hex()


def verify_password(password: str, salt_hex: str, expected_hash_hex: str) -> bool:
    _, computed = hash_password(password, salt_hex)
    return hmac.compare_digest(computed, expected_hash_hex)


def _b64u_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64u_decode(data: str) -> bytes:
    pad = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + pad)


def _sign_payload(payload: Dict[str, Any]) -> str:
    body = _b64u_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = hmac.new(_TOKEN_SECRET, body.encode("ascii"), hashlib.sha256).digest()
    return f"{body}.{_b64u_encode(sig)}"


def _verify_token(token: str, expected_typ: str) -> Dict[str, Any]:
    if not token or "." not in token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication token.",
        )
    parts = token.split(".")
    if len(parts) != 2:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Malformed authentication token.",
        )
    body, sig_b64 = parts
    expected_sig = _b64u_encode(
        hmac.new(_TOKEN_SECRET, body.encode("ascii"), hashlib.sha256).digest()
    )
    if not hmac.compare_digest(sig_b64, expected_sig):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token signature.",
        )
    try:
        payload = json.loads(_b64u_decode(body).decode("utf-8"))
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token payload.",
        ) from exc

    if payload.get("typ") != expected_typ:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token type.",
        )
    if float(payload.get("exp", 0)) < time.time():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication token expired. Please sign in again.",
        )
    jti = payload.get("jti", "")
    if jti:
        with _REVOKED_LOCK:
            if jti in _REVOKED_JTIS:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Session has been signed out.",
                )
        # Persistent server-side session revocation check
        try:
            from ..db import database as db

            if db.is_session_revoked(jti):
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Session has been revoked server-side. Please sign in again.",
                )
        except HTTPException:
            raise
        except Exception:
            pass
    return payload


def create_session_token(
    username: str,
    display_name: str,
    role: str,
    allowed_zone: Optional[str] = None,
    ttl_seconds: int = 8 * 3600,
) -> Tuple[str, int]:
    exp = int(time.time()) + ttl_seconds
    jti = secrets.token_hex(12)
    payload = {
        "typ": "session",
        "jti": jti,
        "sub": username,
        "name": display_name,
        "role": role,
        "allowedZone": allowed_zone,
        "iat": int(time.time()),
        "exp": exp,
    }
    return _sign_payload(payload), exp


def revoke_session_token(token: str) -> None:
    try:
        payload = _verify_token(token, "session")
    except HTTPException:
        return
    jti = payload.get("jti")
    if jti:
        with _REVOKED_LOCK:
            _REVOKED_JTIS.add(jti)
        try:
            from ..db import database as db

            db.revoke_session_db(jti)
        except Exception:
            pass


def create_stream_ticket(camera_id: str, username: str, role: str, ttl_seconds: int = 300) -> Tuple[str, int]:
    """Short-lived camera-scoped ticket so <img> MJPEG streams avoid exposing session tokens."""
    exp = int(time.time()) + ttl_seconds
    payload = {
        "typ": "stream",
        "cam": camera_id,
        "sub": username,
        "role": role,
        "exp": exp,
    }
    return _sign_payload(payload), exp


def verify_stream_ticket(ticket: str, camera_id: str) -> Dict[str, Any]:
    payload = _verify_token(ticket, "stream")
    if payload.get("cam") != camera_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Stream ticket is not valid for this camera.",
        )
    if payload.get("role") not in ("admin", "operator"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Role is not authorized to view live camera streams.",
        )
    return payload


def extract_bearer_token(request: Request) -> Optional[str]:
    auth = request.headers.get("Authorization", "")
    if auth.lower().startswith("bearer "):
        return auth[7:].strip()
    return None


def get_current_user(request: Request) -> Dict[str, Any]:
    token = extract_bearer_token(request)
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required. Sign in to access camera management.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return _verify_token(token, "session")


def require_roles(*allowed_roles: RoleName):
    def _dependency(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
        if user.get("role") not in allowed_roles:
            try:
                from ..db import database as db

                db.record_security_event(
                    category="PERMISSION_DENIED",
                    severity="MEDIUM",
                    actor=str(user.get("sub", "unknown")),
                    resource="rbac-guard",
                    description=f"Role '{user.get('role')}' denied access (requires {', '.join(allowed_roles)}).",
                    dedup_key=f"perm:{user.get('sub')}:{','.join(allowed_roles)}",
                )
            except Exception:
                pass
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Role '{user.get('role')}' is not authorized for this action. Required: {', '.join(allowed_roles)}.",
            )
        return user

    return _dependency


def require_permission(permission: str):
    """Centralized granular permission dependency backed by sec_roles in SQLite."""
    def _dependency(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
        from ..db import database as db

        role = str(user.get("role", ""))
        perms = db.get_effective_permissions(role)
        if permission not in perms:
            db.record_security_event(
                category="PERMISSION_DENIED",
                severity="MEDIUM",
                actor=str(user.get("sub", "unknown")),
                resource=permission,
                description=f"Role '{role}' lacks granular permission '{permission}'.",
                dedup_key=f"gperm:{user.get('sub')}:{permission}",
            )
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Missing required permission: '{permission}'.",
            )
        return user

    return _dependency
