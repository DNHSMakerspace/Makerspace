import unittest

from snapshot_pusher import LatestSnapshotPusher


class LatestSnapshotPusherTest(unittest.TestCase):
    def make(self, results=None):
        pushed = []
        results = list(results or [])

        def push(snapshot):
            pushed.append(snapshot)
            return results.pop(0) if results else True

        pusher = LatestSnapshotPusher(push, min_interval_sec=15)
        return pusher, pushed

    def queue(self, pusher, snapshot):
        # Same as submit() without starting the background thread.
        pusher._pending = snapshot

    def test_quick_second_save_is_not_lost(self):
        pusher, pushed = self.make()
        self.queue(pusher, {"orange": "out"})
        pusher.push_pending_once()
        self.queue(pusher, {"orange": "in"})  # within the interval
        pusher.push_pending_once()
        self.assertEqual(pushed[-1], {"orange": "in"})

    def test_saves_waiting_together_push_only_the_newest(self):
        pusher, pushed = self.make()
        self.queue(pusher, 1)
        self.queue(pusher, 2)
        self.queue(pusher, 3)
        pusher.push_pending_once()
        self.assertEqual(pushed, [3])
        self.assertFalse(pusher.push_pending_once())

    def test_failed_push_is_retried(self):
        pusher, pushed = self.make(results=[False, True])
        self.queue(pusher, "state")
        pusher.push_pending_once()
        pusher.push_pending_once()
        self.assertEqual(pushed, ["state", "state"])

    def test_background_worker_pushes_submitted_snapshot(self):
        import threading
        done = threading.Event()
        pushed = []

        def push(snapshot):
            pushed.append(snapshot)
            done.set()
            return True

        pusher = LatestSnapshotPusher(push, min_interval_sec=0)
        pusher.submit("latest")
        self.assertTrue(done.wait(2))
        self.assertEqual(pushed, ["latest"])


if __name__ == "__main__":
    unittest.main()
