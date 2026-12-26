"""Tests the Google Drive copy against a pretend Google. Nothing leaves this machine.

docker build -t dk-backup:test scripts/backup
docker run --rm -v "$PWD/scripts/backup:/t:ro" --entrypoint python3 dk-backup:test -B /t/test_drive.py
"""
import hashlib
import json
import re
import tempfile
import threading
import unittest
import urllib.parse
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from unittest import mock

import backup
import drive
from common import BackupError

ID = "made-up.apps.googleusercontent.com"


class Google(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def reply(self, code, body, headers=()):
        data = json.dumps(body).encode()
        self.send_response(code)
        for k, v in headers:
            self.send_header(k, v)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def handle_any(self):
        g = self.server
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        url = urllib.parse.urlparse(self.path)
        q = dict(urllib.parse.parse_qsl(url.query))
        if url.path == "/device/code":
            return self.reply(200, {"device_code": "d", "user_code": "ABC-DEF", "verification_url": "https://www.google.com/device",
                                    "expires_in": 60, "interval": 0})
        if url.path == "/token":
            form = dict(urllib.parse.parse_qsl(body.decode()))
            if form["grant_type"] != "refresh_token":
                code = g.sign_in.pop(0)
                if code:
                    return self.reply(428, {"error": code})
                return self.reply(200, {"refresh_token": "r", "access_token": "a", "scope": g.scope})
            if g.signed_out:
                return self.reply(400, {"error": "invalid_grant", "error_description": "Token has been expired or revoked."})
            return self.reply(200, {"access_token": "a"})
        if self.command == "PUT":
            if g.break_uploads:
                g.break_uploads -= 1
                return self.reply(503, {})
            kept = body[:-1] if g.damage else body
            f = g.add(g.pending["name"], kept, g.pending["parents"])
            return self.reply(200, {"id": f["id"]})
        assert self.headers["Authorization"] == "Bearer a"
        if g.full:
            return self.reply(403, {"error": {"message": "The user's Drive storage quota has been exceeded."}})
        if url.path == "/upload/drive/v3/files":
            g.pending = json.loads(body)
            return self.reply(200, {}, [("Location", drive.API + "/put")])
        if self.command == "PATCH":
            g.files[url.path.rsplit("/", 1)[1]].update(json.loads(body))
            return self.reply(200, {})
        if self.command == "POST":
            b = json.loads(body)
            return self.reply(200, g.add(b["name"], b"", ["root"], b["mimeType"]))
        if "q" not in q:
            return self.reply(200, g.files[url.path.rsplit("/", 1)[1]])
        found = [f for f in g.files.values() if not f["trashed"]]
        parent = re.search(r"'([^']+)' in parents", q["q"])
        found = [f for f in found if (f["parents"] == [parent[1]] if parent else f["mime"] == drive.FOLDER_TYPE)]
        start = int(q.get("pageToken", 0))
        more = {"nextPageToken": str(start + 5)} if len(found) > start + 5 else {}
        self.reply(200, {"files": found[start:start + 5], **more})

    do_GET = do_POST = do_PUT = do_PATCH = handle_any


class DriveTest(unittest.TestCase):
    def setUp(self):
        g = self.g = HTTPServer(("127.0.0.1", 0), Google)
        g.files, g.sign_in, g.scope = {}, [None], drive.SCOPE
        g.signed_out = g.damage = g.full = False
        g.break_uploads = 0

        def add(name, data, parents, mime=""):
            f = {"id": f"f{len(g.files)}", "name": name, "parents": parents, "mime": mime, "trashed": False,
                 "sha256Checksum": hashlib.sha256(data).hexdigest()}
            g.files[f["id"]] = f
            return f
        g.add = add
        threading.Thread(target=g.serve_forever, args=(0.01,), daemon=True).start()
        self.addCleanup(g.server_close)
        self.addCleanup(g.shutdown)
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name) / "backups"
        self.dir.mkdir()
        drive.SETTINGS = Path(tmp.name) / "drive.json"
        drive.AUTH = drive.API = f"http://127.0.0.1:{g.server_port}"
        drive.RETRY_WAIT = 0
        drive.save({"client_id": ID, "client_secret": "s", "refresh_token": "r"})

    def local(self, *names):
        for n in names:
            (self.dir / n).write_bytes(n.encode() * 1000)

    def send(self):
        return drive.send(self.dir, backup.NAME, backup.to_remove)

    def on_drive(self):
        return sorted(f["name"] for f in self.g.files.values() if not f["trashed"] and not f["mime"])

    def test_sends_once_and_ignores_other_files(self):
        self.local("dk-2026-01-01_023000.tar.gpg", "dk-2026-01-02_023000.tar.gpg.partial", "notes.txt")
        self.assertIn("1 new copy sent", self.send())
        self.assertIn("0 new copies sent", self.send())
        self.assertEqual(self.on_drive(), ["dk-2026-01-01_023000.tar.gpg"])

    def test_catches_up_and_bins_only_expired_copies(self):
        names = [f"dk-2026-03-{d:02}_023000.tar.gpg" for d in range(1, 31)] + ["dk-2026-01-01_000000-keep.tar.gpg"]
        self.local(*names)
        self.send()
        gone = backup.to_remove(names)
        self.assertTrue(gone)
        self.assertEqual(self.on_drive(), sorted(names))  # still on the NUC, so still on Drive
        for n in gone:
            (self.dir / n).unlink()
        self.send()
        self.assertEqual(self.on_drive(), sorted(set(names) - set(gone)))

    def test_empty_nuc_does_not_empty_drive(self):
        self.local("dk-2026-01-01_023000.tar.gpg", "dk-2026-01-02_023000.tar.gpg")
        self.send()
        for p in self.dir.iterdir():
            p.unlink()
        self.send()
        self.assertEqual(len(self.on_drive()), 2)

    def test_retries_a_dropped_upload(self):
        self.g.break_uploads = 2
        self.local("dk-2026-01-01_023000.tar.gpg")
        self.send()
        self.assertEqual(len(self.on_drive()), 1)

    def test_damaged_upload_is_an_error_and_is_binned(self):
        self.g.damage = True
        self.local("dk-2026-01-01_023000.tar.gpg")
        with self.assertRaisesRegex(BackupError, "didn't match"):
            self.send()
        self.assertEqual(self.on_drive(), [])

    def test_full_drive_and_expired_sign_in_are_explained(self):
        self.local("dk-2026-01-01_023000.tar.gpg")
        self.g.full = True
        with self.assertRaisesRegex(BackupError, "quota"):
            self.send()
        self.g.signed_out = True
        with self.assertRaisesRegex(BackupError, "Run: dk-backup drive"):
            self.send()

    def sign_in(self, scope=drive.SCOPE, answers=(None,)):
        drive.SETTINGS.unlink()
        self.g.scope, self.g.sign_in = scope, list(answers)
        with mock.patch("builtins.input", return_value=ID), mock.patch("getpass.getpass", return_value="s"):
            drive.connect()

    def test_sign_in(self):
        self.sign_in(answers=["authorization_pending", None])
        self.assertEqual(json.loads(drive.SETTINGS.read_text())["refresh_token"], "r")
        self.assertEqual(drive.SETTINGS.stat().st_mode & 0o777, 0o600)

    def test_sign_in_refused_or_not_ticked_saves_nothing(self):
        for kw in ({"answers": ["access_denied"]}, {"scope": "openid"}):
            with self.assertRaises(BackupError):
                self.sign_in(**kw)
            self.assertFalse(drive.SETTINGS.exists())
            drive.save({})


if __name__ == "__main__":
    unittest.main()
