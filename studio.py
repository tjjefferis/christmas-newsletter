#!/usr/bin/env python3
"""
Christmas Newsletter Local Studio Server
Zero-dependency Python 3 server for editing text, uploading & optimizing photos,
syncing local photo folders, and publishing directly to GitHub Pages.
"""

from __future__ import annotations

import argparse
import datetime
import json
import mimetypes
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
import uuid
import webbrowser
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DATA_FILE = BASE_DIR / "data" / "newsletter.json"
PHOTOS_DIR = BASE_DIR / "photos"

MONTH_SLUGS = [
    "01-january",
    "02-february",
    "03-march",
    "04-april",
    "05-may",
    "06-june",
    "07-july",
    "08-august",
    "09-september",
    "10-october",
    "11-november",
    "12-december",
]
VALID_TARGETS = {"hero", *MONTH_SLUGS}

SUPPORTED_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".heic", ".heif", ".bmp", ".tif", ".tiff"}
CONVERT_TO_JPG_EXTENSIONS = {".heic", ".heif", ".bmp", ".tif", ".tiff"}
MAX_IMAGE_DIMENSION = 1800
MAX_UPLOAD_BYTES = 50 * 1024 * 1024  # 50 MB per image

DATA_LOCK = threading.Lock()


def ensure_directories() -> None:
    DATA_FILE.parent.mkdir(parents=True, exist_ok=True)
    for target in ["hero", *MONTH_SLUGS]:
        (PHOTOS_DIR / target).mkdir(parents=True, exist_ok=True)


def read_newsletter() -> dict:
    with DATA_LOCK:
        with DATA_FILE.open("r", encoding="utf-8") as f:
            return json.load(f)


def write_newsletter(payload: dict) -> None:
    with DATA_LOCK:
        tmp_path = DATA_FILE.with_suffix(".json.tmp")
        with tmp_path.open("w", encoding="utf-8") as f:
            json.dump(payload, f, indent=2, ensure_ascii=False)
            f.write("\n")
        os.replace(tmp_path, DATA_FILE)


def sanitize_filename(filename: str) -> str:
    name = os.path.basename(filename or "photo.jpg")
    stem, ext = os.path.splitext(name)
    stem = re.sub(r"[^A-Za-z0-9._-]+", "-", stem).strip("-._")
    if not stem:
        stem = "photo"
    stem = stem[:60]
    ext = ext.lower()
    if ext not in SUPPORTED_EXTENSIONS:
        ext = ".jpg"
    return f"{stem}{ext}"


def get_image_dimensions(path: Path) -> tuple[int, int]:
    if not shutil.which("sips"):
        return (0, 0)
    try:
        res = subprocess.run(
            ["sips", "-g", "pixelWidth", "-g", "pixelHeight", str(path)],
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )
        width = 0
        height = 0
        for line in res.stdout.splitlines():
            line = line.strip()
            if line.startswith("pixelWidth:"):
                width = int(line.split(":", 1)[1].strip())
            elif line.startswith("pixelHeight:"):
                height = int(line.split(":", 1)[1].strip())
        return (width, height)
    except Exception:
        return (0, 0)


def unique_dest_path(target_dir: Path, stem: str, ext: str) -> Path:
    candidate = target_dir / f"{stem}{ext}"
    if not candidate.exists():
        return candidate
    suffix = uuid.uuid4().hex[:6]
    return target_dir / f"{stem}-{suffix}{ext}"


def optimize_and_store_image(source_path: Path, target_slug: str, original_name: str) -> Path:
    """Copy/convert/resize an image into photos/<target_slug>/ for fast web loading."""
    target_dir = PHOTOS_DIR / target_slug
    target_dir.mkdir(parents=True, exist_ok=True)

    clean_name = sanitize_filename(original_name)
    stem, ext = os.path.splitext(clean_name)
    sips_path = shutil.which("sips")

    # Decide output format: convert HEIC/HEIF/TIFF/BMP (or very large PNGs > 2MB) to JPEG
    size_bytes = source_path.stat().st_size
    convert_to_jpg = ext in CONVERT_TO_JPG_EXTENSIONS or (ext == ".png" and size_bytes > 2 * 1024 * 1024)

    if ext == ".gif" or ext == ".webp" or not sips_path:
        dest_path = unique_dest_path(target_dir, stem, ext)
        shutil.copy2(source_path, dest_path)
        return dest_path

    out_ext = ".jpg" if convert_to_jpg else ext
    dest_path = unique_dest_path(target_dir, stem, out_ext)

    width, height = get_image_dimensions(source_path)
    needs_resize = max(width, height) > MAX_IMAGE_DIMENSION

    if convert_to_jpg or needs_resize:
        cmd = ["sips"]
        if convert_to_jpg or out_ext in {".jpg", ".jpeg"}:
            cmd += ["-s", "format", "jpeg", "-s", "formatOptions", "84"]
        if needs_resize:
            cmd += ["-Z", str(MAX_IMAGE_DIMENSION)]
        cmd += [str(source_path), "--out", str(dest_path)]
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=45, check=False)
        if res.returncode == 0 and dest_path.exists():
            return dest_path

    # Fallback: straight copy
    dest_path = unique_dest_path(target_dir, stem, ext)
    shutil.copy2(source_path, dest_path)
    return dest_path


def run_git(args: list[str], timeout: int = 30) -> tuple[int, str, str]:
    try:
        res = subprocess.run(
            ["git", *args],
            cwd=str(BASE_DIR),
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
        return (res.returncode, res.stdout.strip(), res.stderr.strip())
    except Exception as exc:
        return (1, "", str(exc))


def get_git_info() -> dict:
    rc, remote_url, _ = run_git(["remote", "get-url", "origin"])
    repo_url = ""
    pages_url = ""
    if rc == 0 and remote_url:
        # Handle https://github.com/user/repo.git or git@github.com:user/repo.git
        m = re.search(r"github\.com[:/]([^/]+)/([^/.]+?)(?:\.git)?$", remote_url)
        if m:
            owner, repo = m.group(1), m.group(2)
            repo_url = f"https://github.com/{owner}/{repo}"
            if repo.lower() == f"{owner.lower()}.github.io":
                pages_url = f"https://{owner}.github.io/"
            else:
                pages_url = f"https://{owner}.github.io/{repo}/"

    _, status_out, _ = run_git(["status", "--porcelain"])
    _, last_commit, _ = run_git(["log", "-1", "--format=%h · %cr · %s"])
    _, branch, _ = run_git(["rev-parse", "--abbrev-ref", "HEAD"])

    return {
        "hasGit": (BASE_DIR / ".git").exists(),
        "hasRemote": bool(repo_url),
        "repoUrl": repo_url,
        "pagesUrl": pages_url,
        "branch": branch or "main",
        "gitDirty": bool(status_out),
        "lastCommit": last_commit or "Not published yet",
    }


def sync_photo_folders() -> tuple[int, dict]:
    """Scan photos/hero and photos/01-january..12-december for any untracked images."""
    ensure_directories()
    data = read_newsletter()
    added_count = 0

    def process_folder(folder_slug: str, existing_srcs: set[str]) -> list[dict]:
        nonlocal added_count
        folder = PHOTOS_DIR / folder_slug
        new_items: list[dict] = []
        if not folder.exists():
            return new_items

        files = sorted(
            [p for p in folder.iterdir() if p.is_file() and not p.name.startswith(".")],
            key=lambda p: p.name.lower(),
        )
        for path in files:
            ext = path.suffix.lower()
            if ext not in SUPPORTED_EXTENSIONS:
                continue

            rel_path = f"photos/{folder_slug}/{path.name}"
            if rel_path in existing_srcs:
                continue

            # If user dropped an HEIC/TIFF/BMP or oversized photo directly in Finder, optimize it!
            final_path = path
            if ext in CONVERT_TO_JPG_EXTENSIONS:
                converted = optimize_and_store_image(path, folder_slug, path.name)
                if converted != path and converted.exists():
                    try:
                        path.unlink()
                    except OSError:
                        pass
                    final_path = converted
            else:
                w, h = get_image_dimensions(path)
                if max(w, h) > MAX_IMAGE_DIMENSION and shutil.which("sips") and ext in {".jpg", ".jpeg", ".png"}:
                    subprocess.run(
                        ["sips", "-Z", str(MAX_IMAGE_DIMENSION), str(path)],
                        capture_output=True,
                        timeout=30,
                        check=False,
                    )

            final_rel = f"photos/{folder_slug}/{final_path.name}"
            if final_rel in existing_srcs:
                continue

            existing_srcs.add(final_rel)
            added_count += 1
            new_items.append(
                {
                    "id": uuid.uuid4().hex[:10],
                    "src": final_rel,
                    "caption": "",
                }
            )
        return new_items

    # Sync hero photo if none is set yet
    hero_existing = {data["heroPhoto"]["src"]} if data.get("heroPhoto") and data["heroPhoto"].get("src") else set()
    new_hero = process_folder("hero", hero_existing)
    if not data.get("heroPhoto") and new_hero:
        data["heroPhoto"] = new_hero[0]

    # Sync each month
    for month in data.get("months", []):
        slug = month.get("id", "")
        if slug not in MONTH_SLUGS:
            continue
        photos = month.setdefault("photos", [])
        existing_srcs = {p.get("src", "") for p in photos}
        # Remove broken entries whose file was manually deleted in Finder
        photos[:] = [p for p in photos if (BASE_DIR / p.get("src", "")).exists()]
        existing_srcs = {p.get("src", "") for p in photos}
        new_items = process_folder(slug, existing_srcs)
        photos.extend(new_items)

    # Also clear heroPhoto if file was deleted manually
    if data.get("heroPhoto") and not (BASE_DIR / data["heroPhoto"].get("src", "")).exists():
        data["heroPhoto"] = None

    if added_count > 0:
        write_newsletter(data)
    return (added_count, data)


class StudioHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(BASE_DIR), **kwargs)

    def log_message(self, format: str, *args) -> None:  # noqa: A002
        # Keep terminal output clean and readable
        sys.stderr.write(f"[studio] {args[0] if args else format}\n")

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store, must-revalidate")
        super().end_headers()

    def send_json(self, payload: dict, status: int = HTTPStatus.OK) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def read_json_body(self) -> dict:
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/status":
            git_info = get_git_info()
            self.send_json(
                {
                    "local": True,
                    "photosDir": str(PHOTOS_DIR),
                    "projectDir": str(BASE_DIR),
                    **git_info,
                }
            )
            return

        if parsed.path == "/api/newsletter":
            try:
                data = read_newsletter()
                self.send_json(data)
            except Exception as exc:
                self.send_json({"ok": False, "error": str(exc)}, HTTPStatus.INTERNAL_SERVER_ERROR)
            return

        super().do_GET()

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)

        if parsed.path == "/api/save":
            try:
                payload = self.read_json_body()
                if not isinstance(payload, dict) or "months" not in payload:
                    self.send_json({"ok": False, "error": "Invalid newsletter data"}, HTTPStatus.BAD_REQUEST)
                    return
                write_newsletter(payload)
                self.send_json(
                    {
                        "ok": True,
                        "savedAt": datetime.datetime.now().strftime("%H:%M:%S"),
                    }
                )
            except Exception as exc:
                self.send_json({"ok": False, "error": str(exc)}, HTTPStatus.INTERNAL_SERVER_ERROR)
            return

        if parsed.path == "/api/upload":
            try:
                params = urllib.parse.parse_qs(parsed.query)
                target = (params.get("target") or [""])[0]
                filename = (params.get("filename") or ["photo.jpg"])[0]
                if target not in VALID_TARGETS:
                    self.send_json({"ok": False, "error": f"Invalid target folder: {target}"}, HTTPStatus.BAD_REQUEST)
                    return

                content_length = int(self.headers.get("Content-Length", "0"))
                if content_length <= 0 or content_length > MAX_UPLOAD_BYTES:
                    self.send_json(
                        {"ok": False, "error": "File is empty or exceeds 50 MB limit."},
                        HTTPStatus.BAD_REQUEST,
                    )
                    return

                raw_bytes = self.rfile.read(content_length)
                orig_ext = os.path.splitext(filename)[1].lower() or ".jpg"
                with tempfile.NamedTemporaryFile(suffix=orig_ext, delete=False) as tmp:
                    tmp.write(raw_bytes)
                    tmp_path = Path(tmp.name)

                try:
                    dest_path = optimize_and_store_image(tmp_path, target, filename)
                finally:
                    try:
                        tmp_path.unlink()
                    except OSError:
                        pass

                rel_src = f"photos/{target}/{dest_path.name}"
                self.send_json(
                    {
                        "ok": True,
                        "photo": {
                            "id": uuid.uuid4().hex[:10],
                            "src": rel_src,
                            "caption": "",
                        },
                    }
                )
            except Exception as exc:
                self.send_json({"ok": False, "error": str(exc)}, HTTPStatus.INTERNAL_SERVER_ERROR)
            return

        if parsed.path == "/api/delete-photo":
            try:
                body = self.read_json_body()
                rel_src = str(body.get("src", ""))
                candidate = (BASE_DIR / rel_src).resolve()
                photos_root = PHOTOS_DIR.resolve()
                if not str(candidate).startswith(str(photos_root) + os.sep):
                    self.send_json({"ok": False, "error": "Invalid photo path"}, HTTPStatus.BAD_REQUEST)
                    return
                if candidate.exists() and candidate.is_file():
                    candidate.unlink()
                self.send_json({"ok": True})
            except Exception as exc:
                self.send_json({"ok": False, "error": str(exc)}, HTTPStatus.INTERNAL_SERVER_ERROR)
            return

        if parsed.path == "/api/sync-folders":
            try:
                added_count, data = sync_photo_folders()
                self.send_json({"ok": True, "addedCount": added_count, "newsletter": data})
            except Exception as exc:
                self.send_json({"ok": False, "error": str(exc)}, HTTPStatus.INTERNAL_SERVER_ERROR)
            return

        if parsed.path == "/api/open-photos-folder":
            try:
                body = self.read_json_body()
                target = str(body.get("target", "")).strip()
                folder = PHOTOS_DIR / target if target in VALID_TARGETS else PHOTOS_DIR
                folder.mkdir(parents=True, exist_ok=True)
                subprocess.Popen(["open", str(folder)])
                self.send_json({"ok": True, "opened": str(folder)})
            except Exception as exc:
                self.send_json({"ok": False, "error": str(exc)}, HTTPStatus.INTERNAL_SERVER_ERROR)
            return

        if parsed.path == "/api/publish":
            try:
                body = self.read_json_body()
                commit_msg = str(body.get("message", "")).strip()
                if not commit_msg:
                    stamp = datetime.datetime.now().strftime("%Y-%m-%d %H:%M")
                    commit_msg = f"Update Christmas Newsletter ({stamp})"

                git_info = get_git_info()
                if not git_info["hasGit"] or not git_info["hasRemote"]:
                    self.send_json(
                        {
                            "ok": False,
                            "error": "Git repository or GitHub remote is not configured yet.",
                        },
                        HTTPStatus.BAD_REQUEST,
                    )
                    return

                rc, _, err = run_git(["add", "-A"])
                if rc != 0:
                    self.send_json({"ok": False, "error": f"git add failed: {err}"}, HTTPStatus.INTERNAL_SERVER_ERROR)
                    return

                _, status_out, _ = run_git(["status", "--porcelain"])
                committed = False
                if status_out:
                    rc, _, err = run_git(["commit", "-m", commit_msg])
                    if rc != 0:
                        self.send_json(
                            {"ok": False, "error": f"git commit failed: {err}"},
                            HTTPStatus.INTERNAL_SERVER_ERROR,
                        )
                        return
                    committed = True

                branch = git_info["branch"] or "main"
                rc, push_out, push_err = run_git(["push", "origin", branch], timeout=120)
                if rc != 0:
                    self.send_json(
                        {"ok": False, "error": f"git push failed: {push_err or push_out}"},
                        HTTPStatus.INTERNAL_SERVER_ERROR,
                    )
                    return

                updated_git = get_git_info()
                self.send_json(
                    {
                        "ok": True,
                        "committed": committed,
                        "message": "Published to GitHub! GitHub Pages will refresh in ~30 seconds."
                        if committed
                        else "Already up to date on GitHub!",
                        "publishedAt": datetime.datetime.now().strftime("%H:%M:%S"),
                        **updated_git,
                    }
                )
            except Exception as exc:
                self.send_json({"ok": False, "error": str(exc)}, HTTPStatus.INTERNAL_SERVER_ERROR)
            return

        self.send_json({"ok": False, "error": "Not found"}, HTTPStatus.NOT_FOUND)


def find_available_port(preferred: int) -> int:
    import socket

    for port in range(preferred, preferred + 20):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind(("127.0.0.1", port))
                return port
            except OSError:
                continue
    return preferred


def main() -> None:
    parser = argparse.ArgumentParser(description="Christmas Newsletter Local Studio")
    parser.add_argument("--port", type=int, default=8765, help="Local port (default: 8765)")
    parser.add_argument("--no-open", action="store_true", help="Do not open the browser automatically")
    args = parser.parse_args()

    ensure_directories()
    mimetypes.add_type("image/webp", ".webp")
    mimetypes.add_type("image/heic", ".heic")

    port = find_available_port(args.port)
    url = f"http://127.0.0.1:{port}/"
    server = ThreadingHTTPServer(("127.0.0.1", port), StudioHandler)

    print("=" * 60)
    print("  Christmas Newsletter Studio")
    print(f"  Editor URL : {url}")
    print(f"  Photos Dir : {PHOTOS_DIR}")
    print("  Press Ctrl+C to stop the studio server.")
    print("=" * 60)
    sys.stdout.flush()

    if not args.no_open:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping Christmas Newsletter Studio. Merry Christmas!")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
