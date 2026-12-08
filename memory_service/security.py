import os
import hmac
import hashlib

from dataclasses import dataclass
from typing import FrozenSet

from dotenv import load_dotenv
from fastapi import Depends, Header, HTTPException, status

load_dotenv()


# --------------------------------------------------
# PRINCIPAL MODEL
# --------------------------------------------------

@dataclass(frozen=True)
class Principal:
    agent_id: str
    roles: FrozenSet[str]


# --------------------------------------------------
# API KEY CONFIGURATION
# --------------------------------------------------

def _parse_principals() -> dict[str, Principal]:

    raw = os.getenv("VERIMEM_API_KEYS", "").strip()

    principals = {}

    if not raw:
        return principals

    for entry in raw.split(";"):

        parts = entry.strip().split(":", 2)

        if len(parts) != 3 or not all(parts):
            raise RuntimeError(
                "Invalid VERIMEM_API_KEYS format. "
                "Expected key:agent_id:role1,role2"
            )

        key, agent_id, roles_text = (
            part.strip() for part in parts
        )

        principals[key] = Principal(
            agent_id=agent_id,
            roles=frozenset(
                role.strip()
                for role in roles_text.split(",")
                if role.strip()
            )
        )

    return principals


# --------------------------------------------------
# AUTHENTICATION
# --------------------------------------------------

def get_current_principal(
    x_api_key: str | None = Header(default=None)
) -> Principal:

    if not x_api_key:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing API key"
        )

    principals = _parse_principals()

    if not principals:
        raise HTTPException(
            status_code=503,
            detail="API authentication is not configured"
        )

    for configured_key, principal in principals.items():

        if hmac.compare_digest(
            x_api_key,
            configured_key
        ):
            return principal

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid API key"
    )


# --------------------------------------------------
# ROLE-BASED ACCESS CONTROL
# --------------------------------------------------

def require_roles(*allowed_roles: str):

    allowed = frozenset(allowed_roles)

    def dependency(
        principal: Principal = Depends(
            get_current_principal
        )
    ) -> Principal:

        if not principal.roles.intersection(allowed):

            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Insufficient role"
            )

        return principal

    return dependency


# --------------------------------------------------
# AGENT IDENTITY PROTECTION
# --------------------------------------------------

def require_self_or_role(
    requested_agent_id: str,
    principal: Principal,
    privileged_roles: tuple = ("admin", "auditor")
):

    if (
        requested_agent_id != principal.agent_id
        and not principal.roles.intersection(
            privileged_roles
        )
    ):

        raise HTTPException(
            status_code=403,
            detail="Cannot access another agent's identity"
        )


# --------------------------------------------------
# HMAC PSEUDONYMISATION
# --------------------------------------------------

def hmac_pseudonym(
    value: str,
    *,
    key: str | None = None,
    namespace: str = "value"
) -> str:

    secret = (
        key
        if key is not None
        else os.getenv("VERIMEM_HMAC_KEY", "")
    )

    if len(secret.encode("utf-8")) < 32:

        raise RuntimeError(
            "VERIMEM_HMAC_KEY must contain at least 32 bytes"
        )

    canonical = (value or "").strip().casefold()

    message = (
        f"verimem:v1:{namespace}:{canonical}"
    ).encode("utf-8")

    return hmac.new(
        secret.encode("utf-8"),
        message,
        hashlib.sha256
    ).hexdigest()