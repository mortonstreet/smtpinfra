import pytest

from db import event_for_transition


@pytest.mark.parametrize(
    ("previous", "status", "event"),
    [
        (None, "clean", None),
        (None, "listed", "listed"),
        (False, "clean", None),
        (False, "listed", "listed"),
        (True, "listed", None),
        (True, "clean", "delisted"),
        (True, "error", None),
        (False, "error", None),
        (None, "error", None),
    ],
)
def test_event_for_transition_matrix(previous, status, event):
    assert event_for_transition(previous, status) == event
