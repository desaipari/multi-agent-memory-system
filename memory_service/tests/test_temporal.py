
from verimem_core.temporal import validate_transition

def test_open_to_resolved_is_valid():
    assert validate_transition(
        "state",
        "open",
        "resolved"
    ) is True

def test_resolved_to_closed_is_valid():
    assert validate_transition(
        "state",
        "resolved",
        "closed"
    ) is True

def test_closed_to_open_is_invalid():
    assert validate_transition(
        "state",
        "closed",
        "open"
    ) is False

def test_unknown_fact_type_returns_none():
    assert validate_transition(
        "priority",
        "high",
        "low"
    ) is None

def test_same_value_is_valid():
    assert validate_transition(
        "state",
        "open",
        "open"
    ) is True
