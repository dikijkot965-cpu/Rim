import asyncio
import unittest

from fastapi import HTTPException

from app.main import (
    convert_user_supplied_audio,
    health,
    inspect_youtube_url,
    is_allowed_youtube_url,
    safe_track,
)


class MusicApiContractTests(unittest.TestCase):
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
