"""Push state snapshots to slow backup storage without ever losing the last one.

The old throttle *dropped* any save that came within the interval of the
previous push. Toggling an item twice in a few seconds (out of stock, then
back in stock) left the backup holding the first state, and the next Render
restart restored it. This pusher keeps only the newest pending snapshot and
always pushes it eventually, one push at a time.
"""

import threading
import time
from typing import Any, Callable, Optional


class LatestSnapshotPusher:
    def __init__(
        self,
        push: Callable[[Any], bool],
        min_interval_sec: float,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self._push = push
        self._min_interval_sec = max(0.0, min_interval_sec)
        self._sleep = sleep
        self._lock = threading.Lock()
        self._wake = threading.Event()
        self._pending: Optional[Any] = None
        self._worker: Optional[threading.Thread] = None

    def submit(self, snapshot: Any) -> None:
        """Queue a snapshot; it replaces any snapshot not yet pushed."""
        with self._lock:
            self._pending = snapshot
            if self._worker is None or not self._worker.is_alive():
                self._worker = threading.Thread(target=self._run, daemon=True)
                self._worker.start()
        self._wake.set()

    def push_pending_once(self) -> bool:
        """Push the newest pending snapshot, if any. Returns True if one was taken."""
        with self._lock:
            snapshot, self._pending = self._pending, None
        if snapshot is None:
            return False
        if not self._push(snapshot):
            # Keep it for the next round unless a newer snapshot arrived meanwhile.
            with self._lock:
                if self._pending is None:
                    self._pending = snapshot
        return True

    def _run(self) -> None:
        while True:
            self._wake.wait()
            self._wake.clear()
            while self.push_pending_once():
                # Spacing between pushes; saves arriving now are merged into one.
                self._sleep(self._min_interval_sec)
