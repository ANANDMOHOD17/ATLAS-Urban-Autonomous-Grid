from __future__ import annotations

import base64
import hashlib
import hmac
import re
import secrets
import struct
import time
from typing import List, Optional, Tuple
from urllib.parse import quote


def generate_totp_secret() -> str:
    """Generates a 160-bit Base32 TOTP secret compatible with Google Authenticator / Authy."""
    return base64.b32encode(secrets.token_bytes(20)).decode("ascii").rstrip("=")


def build_otpauth_uri(username: str, secret_b32: str, issuer: str = "ATLAS-PS06") -> str:
    label = quote(f"{issuer}:{username}")
    return f"otpauth://totp/{label}?secret={secret_b32}&issuer={quote(issuer)}&algorithm=SHA1&digits=6&period=30"


def _hotp(secret_b32: str, counter: int, digits: int = 6) -> str:
    pad = "=" * (-len(secret_b32) % 8)
    key = base64.b32decode(secret_b32.upper() + pad, casefold=True)
    msg = struct.pack(">Q", counter)
    digest = hmac.new(key, msg, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code_int = (struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF) % (10**digits)
    return str(code_int).zfill(digits)


def verify_totp_code(
    secret_b32: str,
    code: str,
    last_used_step: Optional[int] = None,
    window: int = 1,
    step_seconds: int = 30,
) -> Tuple[bool, Optional[int]]:
    """
    Verifies a 6-digit RFC 6238 TOTP code with +-window tolerance and strict anti-replay step check.
    Returns (valid, matched_time_step).
    """
    clean = (code or "").strip().replace(" ", "")
    if not clean.isdigit() or len(clean) != 6:
        return False, None
    now_step = int(time.time() // step_seconds)
    for delta in range(-window, window + 1):
        step = now_step + delta
        if last_used_step is not None and step <= last_used_step:
            continue
        expected = _hotp(secret_b32, step)
        if hmac.compare_digest(clean, expected):
            return True, step
    return False, None


def generate_recovery_codes(count: int = 8) -> Tuple[List[str], List[str]]:
    """Returns (plaintext_codes_shown_once, sha256_hashes_for_storage)."""
    plain: List[str] = []
    hashed: List[str] = []
    for _ in range(count):
        raw = f"{secrets.token_hex(2).upper()}-{secrets.token_hex(2).upper()}"
        plain.append(raw)
        hashed.append(hashlib.sha256(raw.encode("utf-8")).hexdigest())
    return plain, hashed


def verify_and_consume_recovery_code(code: str, stored_hashes: List[str]) -> Tuple[bool, List[str]]:
    norm = (code or "").strip().upper()
    if not norm:
        return False, stored_hashes
    digest = hashlib.sha256(norm.encode("utf-8")).hexdigest()
    remaining: List[str] = []
    matched = False
    for h in stored_hashes:
        if not matched and hmac.compare_digest(digest, h):
            matched = True
            continue
        remaining.append(h)
    return matched, remaining


def validate_password_policy(password: str, min_len: int = 10) -> Optional[str]:
    if not password or len(password) < min_len:
        return f"Password must be at least {min_len} characters long."
    if not re.search(r"[A-Z]", password):
        return "Password must include at least one uppercase letter."
    if not re.search(r"[a-z]", password):
        return "Password must include at least one lowercase letter."
    if not re.search(r"\d", password):
        return "Password must include at least one digit."
    if not re.search(r"[^A-Za-z0-9]", password):
        return "Password must include at least one special character."
    return None
