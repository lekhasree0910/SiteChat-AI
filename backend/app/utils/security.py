"""SSRF protection and URL safety validation."""

from __future__ import annotations

import ipaddress
import socket
from urllib.parse import urlparse


class UnsafeURLError(ValueError):
    """Raised when a URL fails safety / SSRF validation."""


_BLOCKED_HOSTNAMES = {
    "localhost",
    "localhost.localdomain",
    "ip6-localhost",
    "ip6-loopback",
    "metadata.google.internal",
    "metadata",
}


def _is_ip_blocked(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        return _is_ip_blocked(ip.ipv4_mapped)

    return (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
    )


def validate_url_for_ssrf(url: str, *, allow_local: bool = False) -> str:
    """Validate URL scheme, host, and resolved IPs to prevent SSRF attacks.

    Returns the validated URL string or raises ``UnsafeURLError``.
    """
    if not url or not isinstance(url, str):
        raise UnsafeURLError("URL must be a non-empty string.")

    cleaned = url.strip()
    if len(cleaned) > 2048:
        raise UnsafeURLError("URL exceeds maximum allowed length (2048 characters).")

    parsed = urlparse(cleaned)

    if parsed.scheme.lower() not in ("http", "https"):
        raise UnsafeURLError(
            f"Unsupported URL scheme '{parsed.scheme}'. Only http and https are allowed."
        )

    if not parsed.hostname:
        raise UnsafeURLError("URL must contain a valid hostname.")

    if parsed.username or parsed.password:
        raise UnsafeURLError("URLs containing embedded credentials are not allowed.")

    hostname = parsed.hostname.strip().lower().rstrip(".")

    if not allow_local:
        if hostname in _BLOCKED_HOSTNAMES or hostname.endswith(".local") or hostname.endswith(".internal"):
            raise UnsafeURLError(
                f"Access to internal/local host '{hostname}' is blocked for security reasons."
            )

        # Check direct IP literal first
        try:
            literal_ip = ipaddress.ip_address(hostname)
            if _is_ip_blocked(literal_ip):
                raise UnsafeURLError(
                    f"Access to private/reserved IP address '{literal_ip}' is blocked."
                )
            return cleaned
        except ValueError:
            pass

        # Resolve DNS and verify every returned IP address
        port = parsed.port or (443 if parsed.scheme.lower() == "https" else 80)
        try:
            addr_info = socket.getaddrinfo(hostname, port, type=socket.SOCK_STREAM)
        except socket.gaierror as exc:
            raise UnsafeURLError(
                f"Could not resolve hostname '{hostname}'. Please verify the URL is reachable."
            ) from exc

        if not addr_info:
            raise UnsafeURLError(f"No IP addresses resolved for hostname '{hostname}'.")

        for entry in addr_info:
            ip_str = entry[4][0]
            try:
                resolved_ip = ipaddress.ip_address(ip_str)
            except ValueError:
                continue
            if _is_ip_blocked(resolved_ip):
                raise UnsafeURLError(
                    f"Hostname '{hostname}' resolves to blocked private/internal IP '{resolved_ip}'."
                )

    return cleaned
