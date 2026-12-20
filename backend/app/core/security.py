"""Authentication, password hashing, rate limiting, and authorization helpers."""

import base64
import hashlib
import hmac
import json
import secrets
import time
from collections import defaultdict, deque
from threading import Lock
from typing import Any, Deque, Dict, Optional

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.config import get_settings

bearer_scheme = HTTPBearer(auto_error=False)


def hash_password(password: str, salt: Optional[str] = None) -> str:
    """Hash a password using PBKDF2-HMAC-SHA256 with a random salt."""
    salt_val = salt or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt_val.encode("utf-8"), 100_000
    ).hex()
    return f"{salt_val}${digest}"


def verify_password(password: str, stored_hash: str) -> bool:
    """Verify a password against a stored PBKDF2 hash."""
    if "$" not in stored_hash:
        return False
    salt_val, expected_digest = stored_hash.split("$", 1)
    candidate = hash_password(password, salt_val).split("$", 1)[1]
    return hmac.compare_digest(candidate, expected_digest)


def create_access_token(payload: Dict[str, Any], expires_seconds: int = 86400) -> str:
    """Create a compact HMAC-SHA256 signed token."""
    settings = get_settings()
    body = {
        **payload,
        "iat": int(time.time()),
        "exp": int(time.time()) + expires_seconds,
    }
    raw = json.dumps(body, separators=(",", ":"), sort_keys=True).encode("utf-8")
    b64_body = base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")
    sig = hmac.new(
        settings.SECRET_KEY.encode("utf-8"),
        b64_body.encode("ascii"),
        hashlib.sha256,
    ).hexdigest()
    return f"{b64_body}.{sig}"


def decode_access_token(token: str) -> Optional[Dict[str, Any]]:
    """Validate signature and expiry of a token, returning claims or None."""
    settings = get_settings()
    if "." not in token:
        return None
    b64_body, sig = token.split(".", 1)
    expected_sig = hmac.new(
        settings.SECRET_KEY.encode("utf-8"),
        b64_body.encode("ascii"),
        hashlib.sha256,
    ).hexdigest()
    if not hmac.compare_digest(sig, expected_sig):
        return None
    padded = b64_body + "=" * (-len(b64_body) % 4)
    try:
        data = json.loads(base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8"))
    except Exception:
        return None
    if int(data.get("exp", 0)) < int(time.time()):
        return None
    return data


def get_current_user_claims(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
) -> Dict[str, Any]:
    """Require a valid Bearer token for protected endpoints."""
    if credentials is None or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
        )
    claims = decode_access_token(credentials.credentials)
    if claims is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token",
        )
    return claims


def require_operator_role(
    claims: Dict[str, Any] = Depends(get_current_user_claims),
) -> Dict[str, Any]:
    """Restrict sensitive recovery approvals/executions to admin or operator roles."""
    if claims.get("role") not in ("admin", "operator"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Operator or admin privileges required for this action",
        )
    return claims


class InMemoryRateLimiter:
    """Thread-safe sliding window rate limiter keyed by client/action."""

    def __init__(self) -> None:
        self._buckets: Dict[str, Deque[float]] = defaultdict(deque)
        self._lock = Lock()

    def check(self, key: str, limit_per_minute: int) -> bool:
        now = time.time()
        cutoff = now - 60.0
        with self._lock:
            q = self._buckets[key]
            while q and q[0] < cutoff:
                q.popleft()
            if len(q) >= limit_per_minute:
                return False
            q.append(now)
            return True

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()


rate_limiter = InMemoryRateLimiter()


def enforce_rate_limit(request: Request, scope: str = "api") -> None:
    """Enforce configurable per-minute rate limiting on sensitive endpoints."""
    settings = get_settings()
    client_host = request.client.host if request.client else "unknown"
    key = f"{scope}:{client_host}"
    if not rate_limiter.check(key, settings.RATE_LIMIT_PER_MINUTE):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Rate limit exceeded. Please wait before retrying.",
        )
