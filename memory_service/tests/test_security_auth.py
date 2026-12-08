import pytest
from fastapi import HTTPException
from security import get_current_principal, _parse_principals


def test_parse_api_key_principal(monkeypatch):
    monkeypatch.setenv("VERIMEM_API_KEYS", "abc123:intake_agent:agent;xyz789:admin:admin,auditor")
    principals = _parse_principals()
    assert principals["abc123"].agent_id == "intake_agent"
    assert "agent" in principals["abc123"].roles
    assert principals["xyz789"].roles == frozenset({"admin", "auditor"})


def test_missing_api_key_rejected(monkeypatch):
    monkeypatch.setenv("VERIMEM_API_KEYS", "abc123:intake_agent:agent")
    with pytest.raises(HTTPException) as exc:
        get_current_principal(None)
    assert exc.value.status_code == 401


def test_invalid_api_key_rejected(monkeypatch):
    monkeypatch.setenv("VERIMEM_API_KEYS", "abc123:intake_agent:agent")
    with pytest.raises(HTTPException) as exc:
        get_current_principal("wrong")
    assert exc.value.status_code == 401
