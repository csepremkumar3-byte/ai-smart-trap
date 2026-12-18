"""
Lightweight HMAC-SHA256 JWT authentication & Role-Based Access Control (RBAC).

3 Role Levels:
- overall  : Dr. K. Rameash (All 3 States, All 7 Districts)
- state    : State Nodal Officers (Punjab / Haryana / Rajasthan)
- district : District Agriculture Officers (7 Districts)
"""

import os
import json
import hmac
import time
import base64
import hashlib
from typing import Any, Dict, Optional, Tuple

from fastapi import Depends, HTTPException, Request

from db import fetch_one, get_conn, verify_password

JWT_SECRET = os.getenv("JWT_SECRET", "cicr-pbw-jwt-secret-2026-change-in-prod")
JWT_TTL_SECONDS = int(os.getenv("JWT_TTL_SECONDS", str(24 * 3600)))


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(encoded: str) -> bytes:
    padding = "=" * (-len(encoded) % 4)
    return base64.urlsafe_b64decode(encoded + padding)


def create_jwt(user: Dict[str, Any]) -> str:
    header = {"alg": "HS256", "typ": "JWT"}
    now = int(time.time())
    payload = {
        "sub": user["id"],
        "username": user["username"],
        "name": user["name"],
        "designation": user["designation"],
        "department": user["department"],
        "role_level": user["role_level"],
        "state": user.get("state"),
        "district": user.get("district"),
        "jurisdiction": user.get("jurisdiction"),
        "iat": now,
        "exp": now + JWT_TTL_SECONDS,
    }
    h_b64 = _b64url_encode(json.dumps(header, separators=(",", ":")).encode("utf-8"))
    p_b64 = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    signing_input = f"{h_b64}.{p_b64}".encode("ascii")
    sig = hmac.new(JWT_SECRET.encode("utf-8"), signing_input, hashlib.sha256).digest()
    return f"{h_b64}.{p_b64}.{_b64url_encode(sig)}"


def decode_jwt(token: str) -> Optional[Dict[str, Any]]:
    try:
        parts = token.strip().split(".")
        if len(parts) != 3:
            return None
        h_b64, p_b64, s_b64 = parts
        signing_input = f"{h_b64}.{p_b64}".encode("ascii")
        expected_sig = hmac.new(JWT_SECRET.encode("utf-8"), signing_input, hashlib.sha256).digest()
        actual_sig = _b64url_decode(s_b64)
        if not hmac.compare_digest(expected_sig, actual_sig):
            return None
        payload = json.loads(_b64url_decode(p_b64).decode("utf-8"))
        if int(payload.get("exp", 0)) < int(time.time()):
            return None
        return payload
    except Exception:
        return None


def authenticate_credentials(username: str, password: str) -> Optional[Dict[str, Any]]:
    clean_user = (username or "").strip().lower()
    clean_pass = (password or "").strip()
    if not clean_user or not clean_pass:
        return None
    with get_conn() as conn:
        row = fetch_one(conn, "SELECT * FROM users WHERE LOWER(username) = %s", (clean_user,))
    if not row:
        return None
    if not verify_password(clean_pass, row["password_hash"]):
        return None
    return {
        "id": row["id"],
        "username": row["username"],
        "name": row["name"],
        "designation": row["designation"],
        "department": row["department"],
        "role_level": row["role_level"],
        "state": row["state"],
        "district": row["district"],
        "jurisdiction": row["jurisdiction"],
    }


def _extract_bearer(request: Request) -> Optional[str]:
    auth_header = request.headers.get("authorization") or ""
    if auth_header.lower().startswith("bearer "):
        return auth_header[7:].strip()
    return None


def get_optional_user(request: Request) -> Optional[Dict[str, Any]]:
    token = _extract_bearer(request)
    if not token:
        return None
    payload = decode_jwt(token)
    if not payload:
        return None
    return {
        "id": payload["sub"],
        "username": payload["username"],
        "name": payload["name"],
        "designation": payload["designation"],
        "department": payload["department"],
        "role_level": payload["role_level"],
        "state": payload.get("state"),
        "district": payload.get("district"),
        "jurisdiction": payload.get("jurisdiction"),
    }


def get_current_user(request: Request) -> Dict[str, Any]:
    user = get_optional_user(request)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required. Please sign in.")
    return user


def require_overall_admin(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    if user.get("role_level") != "overall":
        raise HTTPException(status_code=403, detail="Overall National Admin permission required.")
    return user


def can_access_trap(user: Dict[str, Any], trap_state: str, trap_district: str) -> bool:
    level = user.get("role_level")
    if level == "overall":
        return True
    if level == "state":
        return (user.get("state") or "").lower() == (trap_state or "").lower()
    if level == "district":
        return (
            (user.get("state") or "").lower() == (trap_state or "").lower()
            and (user.get("district") or "").lower() == (trap_district or "").lower()
        )
    return False


def build_role_scope_where(user: Optional[Dict[str, Any]]) -> Tuple[str, Tuple[Any, ...]]:
    """Return SQL WHERE fragment & params enforcing user's RBAC scope on traps."""
    if not user or user.get("role_level") == "overall":
        return "1=1", ()
    if user.get("role_level") == "state" and user.get("state"):
        return "LOWER(state) = LOWER(%s)", (user["state"],)
    if user.get("role_level") == "district" and user.get("district"):
        return "LOWER(state) = LOWER(%s) AND LOWER(district) = LOWER(%s)", (
            user["state"],
            user["district"],
        )
    return "1=0", ()
