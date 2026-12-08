import pytest

from fastapi import HTTPException

from security import (
    Principal,
    hmac_pseudonym,
    require_self_or_role,
)


# --------------------------------------------------
# TEST 1: HMAC STABILITY AND NAMESPACE SEPARATION
# --------------------------------------------------

def test_hmac_is_stable_and_namespaced():

    key = "0123456789abcdef0123456789abcdef"

    a = hmac_pseudonym(
        "INC-123",
        key=key,
        namespace="incident"
    )

    b = hmac_pseudonym(
        "inc-123",
        key=key,
        namespace="incident"
    )

    c = hmac_pseudonym(
        "inc-123",
        key=key,
        namespace="fact_value"
    )

    assert a == b
    assert a != c


# --------------------------------------------------
# TEST 2: SHORT KEY REJECTION
# --------------------------------------------------

def test_hmac_rejects_short_key():

    with pytest.raises(RuntimeError):

        hmac_pseudonym(
            "test",
            key="short"
        )


# --------------------------------------------------
# TEST 3: AGENT IMPERSONATION PREVENTION
# --------------------------------------------------

def test_agent_cannot_impersonate_another_agent():

    principal = Principal(
        agent_id="intake_agent",
        roles=frozenset({"agent"})
    )

    with pytest.raises(HTTPException) as exc:

        require_self_or_role(
            "billing_agent",
            principal
        )

    assert exc.value.status_code == 403


# --------------------------------------------------
# TEST 4: AUDITOR ACCESS
# --------------------------------------------------

def test_auditor_can_access_other_agent():

    principal = Principal(
        agent_id="auditor_1",
        roles=frozenset({"auditor"})
    )

    require_self_or_role(
        "billing_agent",
        principal
    )