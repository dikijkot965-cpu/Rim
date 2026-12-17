import asyncio
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from fastapi import HTTPException

from app.main import (
    MAX_RATE_LIMIT_KEYS,
    _request_times,
    convert_user_supplied_audio,
    enforce_rate_limit,
    health,
    inspect_youtube_url,
    is_allowed_youtube_url,
    safe_track,
)


class MusicApiContractTests(unittest.TestCase):

    def test_rate_limiter_bounds_source_cardinality_and_fails_closed(self):
        _request_times.clear()
        try:
            for index in range(MAX_RATE_LIMIT_KEYS):
                request = SimpleNamespace(client=SimpleNamespace(host=f"2001:db8::{index:x}"))
                enforce_rate_limit(request)

            self.assertEqual(len(_request_times), MAX_RATE_LIMIT_KEYS)

            # Existing active clients retain their quota at capacity.
            first_client = SimpleNamespace(client=SimpleNamespace(host="2001:db8::0"))
            enforce_rate_limit(first_client)

            # A new source cannot force an active key out and grow memory.
            new_client = SimpleNamespace(client=SimpleNamespace(host="2001:db8::ffff"))
            with self.assertRaises(HTTPException) as raised:
                enforce_rate_limit(new_client)
            self.assertEqual(raised.exception.status_code, 429)
            self.assertEqual(len(_request_times), MAX_RATE_LIMIT_KEYS)
        finally:
            _request_times.clear()


    def test_rate_limiter_reclaims_expired_source_keys_at_capacity(self):
        _request_times.clear()
        try:
            with patch("app.main.time.monotonic", return_value=100.0):
                for index in range(MAX_RATE_LIMIT_KEYS):
                    request = SimpleNamespace(client=SimpleNamespace(host=f"2001:db8::{index:x}"))
                    enforce_rate_limit(request)

            with patch("app.main.time.monotonic", return_value=161.0):
                new_client = SimpleNamespace(client=SimpleNamespace(host="2001:db8::ffff"))
                enforce_rate_limit(new_client)

            self.assertEqual(len(_request_times), 1)
            self.assertIn("2001:db8::ffff", _request_times)
        finally:
            _request_times.clear()

    def test_youtube_music_search_result_is_metadata_only(self):
        track = safe_track({
            "videoId": "abcdefghijk",
            "title": "Example Song",
            "artists": [{"name": "Example Artist"}],
            "duration_seconds": 183,
            "thumbnails": [{"url": "https://cdn.example.test/art.jpg"}],
        })
        self.assertEqual(track["videoId"], "abcdefghijk")
        self.assertEqual(track["title"], "Example Song")
        self.assertEqual(track["artists"][0]["name"], "Example Artist")
        self.assertTrue(track["url"].startswith("https://music.youtube.com/watch?v="))
        self.assertNotIn("formats", track)
        self.assertNotIn("streamUrl", track)
        self.assertNotIn("downloadUrl", track)

    def test_video_results_and_string_artist_names_are_normalized(self):
        track = safe_track({"videoId": "abcdefghijk", "title": "Live version", "artists": ["Example Artist"], "duration": "205", "kind": "video"})
        self.assertEqual(track["kind"], "video")
        self.assertEqual(track["artists"][0]["name"], "Example Artist")
        self.assertEqual(track["durationSeconds"], 205)

    def test_invalid_youtube_rows_are_dropped(self):
        self.assertIsNone(safe_track({"title": "No video id"}))
        self.assertIsNone(safe_track({"videoId": "abcdefghijk"}))

    def test_yt_dlp_inspection_accepts_only_https_youtube_hosts(self):
        self.assertTrue(is_allowed_youtube_url("https://music.youtube.com/watch?v=abcdefghijk"))
        self.assertTrue(is_allowed_youtube_url("https://youtu.be/abcdefghijk"))
        self.assertFalse(is_allowed_youtube_url("http://youtube.com/watch?v=abcdefghijk"))
        self.assertFalse(is_allowed_youtube_url("https://attacker.example/watch?v=abcdefghijk"))
        self.assertFalse(is_allowed_youtube_url("https://user@youtube.com/watch?v=abcdefghijk"))
        self.assertFalse(is_allowed_youtube_url("https://youtube.com:8443/watch?v=abcdefghijk"))
        self.assertFalse(is_allowed_youtube_url("https://youtube.com:not-a-port/watch?v=abcdefghijk"))

    def test_inspect_route_rejects_invalid_url_without_network_access(self):
        with self.assertRaises(HTTPException) as raised:
            asyncio.run(inspect_youtube_url("http://youtube.com/watch?v=abcdefghijk"))
        self.assertEqual(raised.exception.status_code, 400)

    def test_ffmpeg_conversion_is_disabled_by_default(self):
        with self.assertRaises(HTTPException) as raised:
            asyncio.run(convert_user_supplied_audio(None))
        self.assertEqual(raised.exception.status_code, 404)

    def test_health_reports_metadata_only_and_conversion_default(self):
        payload = asyncio.run(health())
        self.assertEqual(payload["status"], "ok")
        self.assertEqual(payload["ytDlp"], "metadata-inspection-only")
        self.assertFalse(payload["conversionEnabled"])


if __name__ == "__main__":
    unittest.main()
