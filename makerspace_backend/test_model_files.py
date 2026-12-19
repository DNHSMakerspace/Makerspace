"""Behavior tests for uploaded model file storage.

Run: python3 -m unittest makerspace_backend/test_model_files.py
"""

import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))

import model_files  # noqa: E402


class ModelFileStorageTest(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        patcher = mock.patch.object(model_files, "UPLOAD_DIR", Path(self.temp.name))
        patcher.start()
        self.addCleanup(patcher.stop)
        self.addCleanup(self.temp.cleanup)

    def test_saved_stl_can_be_loaded_back(self) -> None:
        model_files.save_model_file("request-1-abc", "part.STL", b"solid x")
        self.assertEqual(model_files.load_model_file("request-1-abc"), (b"solid x", "model/stl"))

    def test_missing_file_returns_none(self) -> None:
        self.assertIsNone(model_files.load_model_file("request-404"))

    def test_reupload_replaces_file_with_other_extension(self) -> None:
        model_files.save_model_file("request-2", "a.stl", b"old")
        model_files.save_model_file("request-2", "a.3mf", b"new")
        self.assertEqual(model_files.load_model_file("request-2"), (b"new", "model/3mf"))

    def test_rejects_other_file_types(self) -> None:
        with self.assertRaises(model_files.ModelFileError) as caught:
            model_files.save_model_file("request-3", "virus.exe", b"x")
        self.assertEqual(caught.exception.status, 400)

    def test_rejects_path_traversal_ids(self) -> None:
        with self.assertRaises(model_files.ModelFileError):
            model_files.save_model_file("../../etc", "a.stl", b"x")
        with self.assertRaises(model_files.ModelFileError):
            model_files.load_model_file("../db")

    def test_rejects_empty_and_oversized_uploads(self) -> None:
        with self.assertRaises(model_files.ModelFileError):
            model_files.validate_upload_size(0)
        with self.assertRaises(model_files.ModelFileError) as caught:
            model_files.validate_upload_size(model_files.MAX_MODEL_BYTES + 1)
        self.assertEqual(caught.exception.status, 413)


if __name__ == "__main__":
    unittest.main()
