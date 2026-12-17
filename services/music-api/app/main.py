from __future__ import annotations

import asyncio
import ipaddress
import os
import re
import shutil
import subprocess
import time
from collections import OrderedDict, deque
from urllib.parse import urlparse

import httpx
from fastapi import FastAPI, File, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from ytmusicapi import YTMusic
from yt_dlp import YoutubeDL

APP_NAME = "RIM Music API"
MAX_QUERY = 160
MAX_RESULTS = 50
MAX_UPLOAD_BYTES = 25 * 1024 * 1024
MAX_CONVERTED_BYTES = 64 * 1024 * 1024
RATE_WINDOW_SECONDS = 60
RATE_LIMIT_PER_IP = 30
MAX_RATE_LIMIT_KEYS = 5000
MUSICBRAINZ_USER_AGENT = os.getenv(
    "MUSICBRAINZ_USER_AGENT",
    "RIM-Music/1.0 (https://github.com/dikijkot965-cpu/Rim)",
)
ALLOWED_ORIGINS = [
    value.strip()
    for value in os.getenv("RIM_MUSIC_ALLOWED_ORIGINS", "").split(",")
    if value.strip()
]
ENABLE_CONVERSION = os.getenv("RIM_MUSIC_ENABLE_CONVERSION", "false").lower() == "true"

app = FastAPI(title=APP_NAME, version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type", "Accept"],
)

_request_times: OrderedDict[str, deque[float]] = OrderedDict()
_musicbrainz_lock = asyncio.Lock()
_musicbrainz_last_request = 0.0
_conversion_semaphore = asyncio.Semaphore(2)
_ytmusic: YTMusic | None = None


def client_key(request: Request) -> str:
    host = request.client.host if request.client else "unknown"
    try:
        return str(ipaddress.ip_address(host))
    except ValueError:
        return "unknown"


def enforce_rate_limit(request: Request) -> None:
    now = time.monotonic()
    key = client_key(request)
    events = _request_times.get(key)

    if events is None:
        # Keep the in-process limiter bounded even when requests arrive from a
        # high-cardinality set of source addresses. Evict only expired LRU keys;
        # when every slot is active, fail closed instead of growing memory or
        # evicting a live client's quota.
        if len(_request_times) >= MAX_RATE_LIMIT_KEYS:
            expired_keys = [
                stale_key for stale_key, stale_events in _request_times.items()
                if not stale_events or now - stale_events[-1] > RATE_WINDOW_SECONDS
            ]
            for stale_key in expired_keys:
                _request_times.pop(stale_key, None)
        if len(_request_times) >= MAX_RATE_LIMIT_KEYS:
            raise HTTPException(status_code=429, detail="Rate limit capacity reached; retry later.")
        events = deque()
        _request_times[key] = events
    else:
        _request_times.move_to_end(key)

    while events and now - events[0] > RATE_WINDOW_SECONDS:
        events.popleft()
    if len(events) >= RATE_LIMIT_PER_IP:
        raise HTTPException(status_code=429, detail="Rate limit exceeded; retry later.")
    events.append(now)


def is_allowed_youtube_url(value: str) -> bool:
    try:
        parsed = urlparse(value)
        host = (parsed.hostname or "").lower()
        port = parsed.port
    except ValueError:
        return False
    allowed_hosts = {"youtube.com", "www.youtube.com", "music.youtube.com", "youtu.be", "www.youtu.be"}
    return (
        parsed.scheme == "https"
        and host in allowed_hosts
        and not parsed.username
        and not parsed.password
        and port in (None, 443)
    )


def get_ytmusic() -> YTMusic:
    global _ytmusic
    if _ytmusic is None:
        _ytmusic = YTMusic()
    return _ytmusic


def safe_track(row: dict) -> dict | None:
    video_id = str(row.get("videoId") or "").strip()
    title = str(row.get("title") or "").strip()
    if not re.fullmatch(r"[A-Za-z0-9_-]{6,32}", video_id) or not title:
        return None
    artists = [
        {"name": str(item.get("name") if isinstance(item, dict) else item)[:100]}
        for item in (row.get("artists") or [])
        if (item.get("name") if isinstance(item, dict) else item)
    ]
    thumbnails = [
        {"url": str(item.get("url") or "")}
        for item in (row.get("thumbnails") or [])
        if isinstance(item, dict) and str(item.get("url", "")).startswith("https://")
    ]
    try:
        duration = max(0, min(86400, int(row.get("duration_seconds") or row.get("duration") or 0)))
    except (TypeError, ValueError):
        duration = 0
    result_type = str(row.get("resultType") or row.get("kind") or "song").lower()
    return {
        "videoId": video_id, "title": title[:180], "artists": artists,
        "durationSeconds": duration, "kind": "video" if result_type == "video" else "song",
        "thumbnails": thumbnails[-3:], "url": f"https://music.youtube.com/watch?v={video_id}",
    }


@app.middleware("http")
async def rate_limit_middleware(request: Request, call_next):
    if request.url.path.startswith("/v1/") and request.url.path != "/v1/health":
        enforce_rate_limit(request)
    return await call_next(request)


@app.get("/v1/health")
async def health():
    return {
        "status": "ok",
        "youtubeMusic": "metadata-search",
        "ytDlp": "metadata-inspection-only",
        "ffmpeg": bool(shutil.which("ffmpeg")),
        "conversionEnabled": ENABLE_CONVERSION,
    }


@app.get("/v1/search")
async def search_youtube_music(
    query: str = Query(min_length=1, max_length=MAX_QUERY),
    limit: int = Query(default=20, ge=1, le=MAX_RESULTS),
):
    normalized = " ".join(query.split())
    if not normalized:
        return {"tracks": []}
    ytm = get_ytmusic()
    try:
        song_rows = await asyncio.to_thread(ytm.search, normalized, filter="songs", limit=limit)
    except Exception as exc:
        song_rows, song_error = [], exc
    else:
        song_error = None
    try:
        video_rows = await asyncio.to_thread(ytm.search, normalized, filter="videos", limit=limit)
    except Exception as exc:
        video_rows, video_error = [], exc
    else:
        video_error = None
    if song_error and video_error:
        raise HTTPException(status_code=502, detail="YouTube Music search failed.") from song_error
    tracks, seen = [], set()
    for row, kind in [(item, "song") for item in (song_rows or [])] + [(item, "video") for item in (video_rows or [])]:
        if not isinstance(row, dict):
            continue
        track = safe_track({**row, "kind": kind})
        if not track or track["videoId"] in seen:
            continue
        seen.add(track["videoId"])
        tracks.append(track)
        if len(tracks) >= limit:
            break
    return {"tracks": tracks}


@app.get("/v1/metadata")
async def musicbrainz_metadata(
    query: str = Query(min_length=1, max_length=MAX_QUERY),
    limit: int = Query(default=5, ge=1, le=10),
):
    global _musicbrainz_last_request
    normalized = " ".join(query.split())
    if not normalized:
        return {"recordings": []}
    async with _musicbrainz_lock:
        delay = 1.05 - (time.monotonic() - _musicbrainz_last_request)
        if delay > 0:
            await asyncio.sleep(delay)
        try:
            async with httpx.AsyncClient(timeout=8.0, headers={"User-Agent": MUSICBRAINZ_USER_AGENT}) as client:
                response = await client.get(
                    "https://musicbrainz.org/ws/2/recording/",
                    params={"query": normalized, "fmt": "json", "limit": limit},
                )
                response.raise_for_status()
                payload = response.json()
        except httpx.HTTPError as exc:
            raise HTTPException(status_code=502, detail="MusicBrainz metadata service failed.") from exc
        finally:
            _musicbrainz_last_request = time.monotonic()
    recordings = []
    for row in payload.get("recordings", []):
        artists = [
            item.get("artist", {}).get("name", "")
            for item in row.get("artist-credit", [])
            if isinstance(item, dict) and isinstance(item.get("artist"), dict)
        ]
        recordings.append({
            "id": row.get("id"),
            "title": str(row.get("title") or "")[:180],
            "artist": ", ".join(filter(None, artists))[:160],
            "lengthMs": row.get("length"),
            "firstReleaseDate": row.get("first-release-date"),
            "score": row.get("score", 0),
        })
    return {"recordings": recordings}


@app.get("/v1/inspect")
async def inspect_youtube_url(url: str = Query(min_length=12, max_length=2048)):
    if not is_allowed_youtube_url(url):
        raise HTTPException(status_code=400, detail="Only HTTPS YouTube URLs are accepted.")
    options = {
        "quiet": True,
        "no_warnings": True,
        "skip_download": True,
        "socket_timeout": 10,
        "noplaylist": True,
        "extract_flat": False,
    }
    try:
        with YoutubeDL(options) as downloader:
            info = await asyncio.to_thread(downloader.extract_info, url, download=False)
    except Exception as exc:
        raise HTTPException(status_code=502, detail="YouTube metadata inspection failed.") from exc
    if not isinstance(info, dict):
        raise HTTPException(status_code=404, detail="No YouTube metadata was returned.")
    # Deliberately return descriptive metadata only: no media formats, signed URLs,
    # cookies, headers, or download endpoints are exposed to the browser.
    return {
        "title": str(info.get("title") or "")[:180],
        "artist": str(info.get("artist") or info.get("uploader") or "")[:160],
        "durationSeconds": max(0, int(info.get("duration") or 0)),
        "webpageUrl": str(info.get("webpage_url") or url)[:2048],
    }


@app.post("/v1/convert")
async def convert_user_supplied_audio(file: UploadFile = File(...)):
    if not ENABLE_CONVERSION:
        raise HTTPException(status_code=404, detail="Audio conversion is disabled on this service.")
    if not shutil.which("ffmpeg"):
        raise HTTPException(status_code=503, detail="FFmpeg is not installed.")
    if file.content_type and not file.content_type.startswith("audio/") and file.content_type != "application/octet-stream":
        raise HTTPException(status_code=415, detail="An audio file is required.")
    data = await file.read(MAX_UPLOAD_BYTES + 1)
    if not data:
        raise HTTPException(status_code=400, detail="The uploaded file is empty.")
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Audio upload exceeds the 25 MiB limit.")
    command = [
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-i", "pipe:0",
        "-map", "0:a:0", "-vn", "-codec:a", "libmp3lame", "-b:a", "192k",
        "-fs", str(MAX_CONVERTED_BYTES), "-f", "mp3", "pipe:1",
    ]
    try:
        async with _conversion_semaphore:
            process = await asyncio.create_subprocess_exec(
                *command,
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
            )
            output, error = await asyncio.wait_for(process.communicate(data), timeout=60)
    except asyncio.TimeoutError as exc:
        process.kill()
        await process.wait()
        raise HTTPException(status_code=408, detail="Audio conversion timed out.") from exc
    if process.returncode != 0:
        raise HTTPException(status_code=422, detail="FFmpeg could not convert this audio file.")
    if not output or len(output) > MAX_CONVERTED_BYTES:
        raise HTTPException(status_code=413, detail="Converted audio is empty or exceeds the output limit.")
    return Response(
        content=output,
        media_type="audio/mpeg",
        headers={"Content-Disposition": 'attachment; filename="rim-converted-audio.mp3"'},
    )
