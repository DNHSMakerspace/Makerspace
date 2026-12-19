"""Tiny thread-safe cache whose entries are read with a maximum age.

The inventory feed proxy uses it so most page loads don't wait on the
school Flask server (each Flask round trip takes a second or more).
Callers pick the age at read time, which lets one entry serve as both a
"fresh" answer and a stale fallback when Flask is unreachable.
"""

from __future__ import annotations

import threading
import time
from typing import Any, Callable, Dict, Hashable, Optional, Tuple


class TTLCache:
    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._clock = clock
        self._entries: Dict[Hashable, Tuple[float, Any]] = {}
        self._lock = threading.Lock()

    def get(self, key: Hashable, max_age: float) -> Optional[Any]:
        """Return the value stored for key if it is at most max_age seconds old."""
        with self._lock:
            entry = self._entries.get(key)
        if entry is None:
            return None
        stored_at, value = entry
        if self._clock() - stored_at > max_age:
            return None
        return value

    def set(self, key: Hashable, value: Any) -> None:
        with self._lock:
            self._entries[key] = (self._clock(), value)

    def delete(self, key: Hashable) -> None:
        with self._lock:
            self._entries.pop(key, None)
