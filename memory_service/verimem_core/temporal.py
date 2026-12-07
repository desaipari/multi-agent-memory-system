
"""
Fact-type-aware temporal transition validation.

This module checks whether a newer observation represents
a plausible update for a particular ITSM fact type.

It does not determine truth by itself.
Source reliability and the existing confidence model
remain responsible for evaluating evidence.
"""

VALID_STATE_TRANSITIONS = {
    "new": {
        "open",
        "in_progress",
        "cancelled"
    },

    "open": {
        "in_progress",
        "resolved",
        "cancelled"
    },

    "in_progress": {
        "open",
        "resolved",
        "cancelled"
    },

    "resolved": {
        "closed",
        "open"
    },

    "closed": set(),

    "cancelled": set()
}

def validate_transition(
    fact_type,
    old_value,
    new_value
):
    """
    Returns:
        True  -> plausible transition
        False -> invalid transition
        None  -> transition rules unavailable
    """

    if old_value is None or new_value is None:
        return None

    old_value = str(old_value).strip().lower()
    new_value = str(new_value).strip().lower()

    if old_value == new_value:
        return True

    if fact_type == "state":

        allowed = VALID_STATE_TRANSITIONS.get(
            old_value
        )

        if allowed is None:
            return None

        return new_value in allowed

    # No generic transition rule is assumed for
    # priority, urgency, impact or other fact types.
    return None
