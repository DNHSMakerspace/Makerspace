import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from ttl_cache import TTLCache  # noqa: E402


class FakeClock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


class TTLCacheTest(unittest.TestCase):
    def setUp(self) -> None:
        self.clock = FakeClock()
        self.cache = TTLCache(clock=self.clock)

    def test_returns_value_within_max_age(self) -> None:
        self.cache.set("feed", [1, 2])
        self.clock.now += 10
        self.assertEqual(self.cache.get("feed", max_age=20), [1, 2])

    def test_expires_after_max_age(self) -> None:
        self.cache.set("feed", [1, 2])
        self.clock.now += 21
        self.assertIsNone(self.cache.get("feed", max_age=20))

    def test_same_entry_serves_as_stale_fallback(self) -> None:
        self.cache.set("feed", [1, 2])
        self.clock.now += 300
        self.assertIsNone(self.cache.get("feed", max_age=20))
        self.assertEqual(self.cache.get("feed", max_age=3600), [1, 2])

    def test_missing_key_returns_none(self) -> None:
        self.assertIsNone(self.cache.get("nothing", max_age=60))

    def test_delete_removes_entry(self) -> None:
        self.cache.set("cookie", "abc")
        self.cache.delete("cookie")
        self.assertIsNone(self.cache.get("cookie", max_age=60))
        self.cache.delete("cookie")  # deleting twice is harmless


if __name__ == "__main__":
    unittest.main()
