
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

from datetime import datetime, timezone

from verimem_core.types import Observation
from verimem_core.resolver import (
    get_temporal_transition_diagnostics
)


def test_temporal_diagnostics_detect_valid_transition():

    observations = [
        Observation(
            fact_id="old",
            agent_id="delivery_agent",
            fact_type="state",
            value="open",
            extraction_type="direct",
            observed_at=datetime(
                2026, 1, 1,
                tzinfo=timezone.utc
            )
        ),

        Observation(
            fact_id="new",
            agent_id="delivery_agent",
            fact_type="state",
            value="resolved",
            extraction_type="direct",
            observed_at=datetime(
                2026, 1, 2,
                tzinfo=timezone.utc
            )
        )
    ]

    result = get_temporal_transition_diagnostics(
        observations
    )

    assert result["checked"] is True
    assert result["valid"] is True


def test_temporal_diagnostics_detect_invalid_transition():

    observations = [
        Observation(
            fact_id="old",
            agent_id="delivery_agent",
            fact_type="state",
            value="closed",
            extraction_type="direct",
            observed_at=datetime(
                2026, 1, 1,
                tzinfo=timezone.utc
            )
        ),

        Observation(
            fact_id="new",
            agent_id="delivery_agent",
            fact_type="state",
            value="open",
            extraction_type="direct",
            observed_at=datetime(
                2026, 1, 2,
                tzinfo=timezone.utc
            )
        )
    ]

    result = get_temporal_transition_diagnostics(
        observations
    )

    assert result["checked"] is True
    assert result["valid"] is False