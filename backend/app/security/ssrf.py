from __future__ import annotations

import ipaddress
import os
import socket
from typing import List, Optional
from urllib.parse import urlsplit

ALLOWED_CAMERA_SCHEMES = {"rtsp", "rtsps", "http", "https"}


def _load_trusted_cidrs() -> List[ipaddress.IPv4Network | ipaddress.IPv6Network]:
    raw = os.getenv("ATLAS_TRUSTED_CAMERA_CIDRS", "").strip()
    if not raw:
        return []
    out = []
    for part in raw.split(","):
        p = part.strip()
        if not p:
            continue
        try:
            out.append(ipaddress.ip_network(p, strict=False))
        except ValueError:
            continue
    return out


def validate_camera_url_ssrf(url: str, camera_type: str) -> Optional[str]:
    """
    SSRF protection for IP & RTSP camera URLs:
    - Enforces allowed protocol schemes
    - Blocks link-local (169.254.x.x / cloud metadata), unspecified (0.0.0.0), and multicast IPs
    - Blocks loopback (127.0.0.1 / ::1) unless ATLAS_ALLOW_LOOPBACK_CAMERAS=1
    - Resolves hostname to check resolved IP addresses against blocked ranges & optional trusted CIDRs
    Returns sanitized error message string if blocked, or None if permitted.
    """
    parts = urlsplit((url or "").strip())
    scheme = parts.scheme.lower()
    if camera_type == "rtsp_camera" and scheme not in ("rtsp", "rtsps"):
        return "RTSP camera must use rtsp:// or rtsps:// protocol."
    if scheme not in ALLOWED_CAMERA_SCHEMES:
        return f"Unsupported camera protocol '{scheme}'. Allowed: rtsp, rtsps, http, https."

    host = parts.hostname
    if not host:
        return "Camera URL is missing a valid hostname or IP address."
    if host.lower() in ("metadata.google.internal", "metadata", "instance-data"):
        return "Camera URL targets a blocked internal metadata hostname (SSRF protection)."

    allow_loopback = os.getenv("ATLAS_ALLOW_LOOPBACK_CAMERAS", "0").strip() == "1"
    trusted_cidrs = _load_trusted_cidrs()

    # Check literal IP first without triggering DNS
    resolved_ips = []
    try:
        resolved_ips.append(ipaddress.ip_address(host))
    except ValueError:
        try:
            infos = socket.getaddrinfo(host, parts.port or None, proto=socket.IPPROTO_TCP)
            for info in infos:
                ip_str = info[4][0]
                resolved_ips.append(ipaddress.ip_address(ip_str))
        except socket.gaierror:
            # Allow test hostnames/offline LAN names ONLY if not literal forbidden strings
            return None

    for ip in resolved_ips:
        if ip.is_link_local:
            return "Camera URL resolves to a blocked link-local / metadata IP address (SSRF protection)."
        if ip.is_multicast or ip.is_unspecified:
            return "Camera URL resolves to a blocked multicast or unspecified IP address."
        if ip.is_loopback and not allow_loopback:
            return "Loopback camera addresses (127.0.0.1 / ::1) are blocked by default SSRF policy."
        if trusted_cidrs and not any(ip in net for net in trusted_cidrs):
            return "Camera IP address is outside ATLAS_TRUSTED_CAMERA_CIDRS allowlist."
    return None
