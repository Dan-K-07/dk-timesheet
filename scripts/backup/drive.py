"""Keeps a second copy of the encrypted backups in Google Drive.

Uses the `drive.file` permission, so it can only see files it made itself and
nothing else in the Drive. Sign-in uses a code typed at google.com/device, so
the NUC never sees the Google password.
"""
import getpass
import http.client
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from common import BackupError, plural, say, sha256_file

SETTINGS = Path("/config/google-drive.json")
AUTH = "https://oauth2.googleapis.com"
API = "https://www.googleapis.com"
SCOPE = "https://www.googleapis.com/auth/drive.file"
FOLDER = "DK Timesheet & Jobs Backups"
FOLDER_TYPE = "application/vnd.google-apps.folder"
RETRY_WAIT = 3


def is_set_up():
    return SETTINGS.exists()


def save(settings):
    new = SETTINGS.with_suffix(".new")
    new.touch(mode=0o600)
    new.write_text(json.dumps(settings))
    new.rename(SETTINGS)


def explain(error):
    try:
        body = json.loads(error.read())
        detail = body.get("error_description") or body.get("error")
        if isinstance(detail, dict):
            detail = detail.get("message")
        return body.get("error") if isinstance(body.get("error"), str) else "", f"{error.code}: {detail}"
    except (ValueError, AttributeError):
        return "", f"error {error.code}"


def post_form(path, **fields):
    """Returns (answer, error code). Used only for signing in."""
    data = urllib.parse.urlencode(fields).encode()
    for attempt in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(AUTH + path, data=data), timeout=30) as res:
                return json.load(res), ""
        except urllib.error.HTTPError as e:
            code, detail = explain(e)
            if e.code < 500:
                return {"detail": detail}, code or "unknown"
        except (OSError, http.client.HTTPException) as e:
            detail = str(e)
        time.sleep(RETRY_WAIT * (attempt + 1))
    raise BackupError(f"Couldn't reach Google. {detail}")


# ---------------------------------------------------------------- signing in

def connect():
    if is_set_up():
        if input("Google Drive is already connected. Sign in again? (y/N) ").strip().lower() != "y":
            return
    say("Paste the two values from Google Cloud (see docs/backups.md).")
    client_id = input("1. Client ID: ").strip()
    if not client_id.endswith(".apps.googleusercontent.com"):
        raise BackupError("That isn't a client ID. It ends with .apps.googleusercontent.com")
    client_secret = getpass.getpass("2. Client secret (hidden): ").strip()
    answer, error = post_form("/device/code", client_id=client_id, scope=SCOPE)
    if error:
        raise BackupError("Google didn't accept that client ID. Check its type is 'TVs and Limited Input devices'.\n"
                          f"  Details: {answer['detail']}")
    say(f"\n3. On any device, open {answer['verification_url']} and enter this code:\n\n      {answer['user_code']}\n")
    say("   Waiting for you to allow it...")
    wait, ends = answer.get("interval", 5), time.time() + answer["expires_in"]
    while time.time() < ends:
        time.sleep(wait)
        token, error = post_form("/token", client_id=client_id, client_secret=client_secret,
                                 device_code=answer["device_code"],
                                 grant_type="urn:ietf:params:oauth:grant-type:device_code")
        if not error:
            if SCOPE not in token.get("scope", "").split():
                raise BackupError("Google Drive access wasn't ticked. Run dk-backup drive again and allow it.")
            save({"client_id": client_id, "client_secret": client_secret, "refresh_token": token["refresh_token"]})
            say("   Connected.")
            return
        if error == "slow_down":
            wait += 5
        elif error == "access_denied":
            raise BackupError("Access was refused at Google. Run dk-backup drive to try again.")
        elif error != "authorization_pending":
            raise BackupError(f"Google sign-in failed. Check the client secret.\n  Details: {token['detail']}")
    raise BackupError("The code ran out. Run dk-backup drive to get a new one.")


# ---------------------------------------------------------------- talking to Drive

class Drive:
    def __init__(self):
        s = json.loads(SETTINGS.read_text())
        token, error = post_form("/token", client_id=s["client_id"], client_secret=s["client_secret"],
                                 refresh_token=s["refresh_token"], grant_type="refresh_token")
        if error:
            raise BackupError("Google no longer accepts the saved sign-in. Run: dk-backup drive\n"
                              f"  Details: {token['detail']}")
        self.auth = {"Authorization": "Bearer " + token["access_token"]}

    def call(self, method, url, body=None, headers=None):
        """One request, tried again if Google is busy. Returns (answer, headers)."""
        data = None if body is None else json.dumps(body).encode()
        headers = dict(self.auth, **{"Content-Type": "application/json"}, **(headers or {}))
        for attempt in range(4):
            try:
                req = urllib.request.Request(url, data=data, method=method, headers=headers)
                with urllib.request.urlopen(req, timeout=60) as res:
                    return json.loads(res.read() or b"{}"), res.headers
            except urllib.error.HTTPError as e:
                _, detail = explain(e)
                if e.code not in (408, 429) and e.code < 500:
                    break
            except (OSError, http.client.HTTPException) as e:
                detail = str(e)
            time.sleep(RETRY_WAIT * (attempt + 1))
        raise BackupError(f"Google Drive said {detail}")

    def find(self, query):
        found, page = [], ""
        while True:
            params = {"q": query + " and trashed = false", "pageSize": 1000,
                      "fields": "nextPageToken,files(id,name,size,sha256Checksum)"}
            if page:
                params["pageToken"] = page
            answer, _ = self.call("GET", f"{API}/drive/v3/files?{urllib.parse.urlencode(params)}")
            found += answer.get("files", [])
            page = answer.get("nextPageToken")
            if not page:
                return found

    def folder(self):
        found = self.find(f"name = '{FOLDER}' and mimeType = '{FOLDER_TYPE}'")
        if found:
            return found[0]["id"]
        return self.call("POST", f"{API}/drive/v3/files", {"name": FOLDER, "mimeType": FOLDER_TYPE})[0]["id"]

    def upload(self, path, folder, checksum):
        size = path.stat().st_size
        problem = ""
        for attempt in range(3):
            if attempt:
                time.sleep(RETRY_WAIT * attempt)
            _, headers = self.call("POST", f"{API}/upload/drive/v3/files?uploadType=resumable",
                                   {"name": path.name, "parents": [folder]},
                                   {"X-Upload-Content-Type": "application/octet-stream", "X-Upload-Content-Length": str(size)})
            try:
                with open(path, "rb") as f:
                    req = urllib.request.Request(headers["Location"], data=f, method="PUT", headers={
                        "Content-Length": str(size), "Content-Type": "application/octet-stream"})
                    with urllib.request.urlopen(req, timeout=600) as res:
                        made = json.load(res)
            except urllib.error.HTTPError as e:
                problem = explain(e)[1]
                continue
            except (OSError, ValueError, http.client.HTTPException) as e:
                problem = str(e)
                continue
            stored, _ = self.call("GET", f"{API}/drive/v3/files/{made['id']}?fields=sha256Checksum")
            if stored.get("sha256Checksum") == checksum:
                return
            self.bin(made["id"])
            problem = "the copy didn't match"
        raise BackupError(f"Uploading {path.name} failed: {problem}")

    def bin(self, file_id):
        """Moves to the Drive bin, where Google keeps it for 30 more days."""
        self.call("PATCH", f"{API}/drive/v3/files/{file_id}", {"trashed": True})


def send(backup_dir, name_pattern, to_remove):
    """Uploads every backup Drive doesn't have yet, so a missed night catches up."""
    drive = Drive()
    folder = drive.folder()
    there = {}
    for f in drive.find(f"'{folder}' in parents"):
        there.setdefault(f["name"], []).append(f)
    local = sorted(p for p in backup_dir.iterdir() if name_pattern.match(p.name))
    sent = 0
    for path in local:
        checksum = sha256_file(path)
        copies = there.get(path.name, [])
        if any(c.get("sha256Checksum") == checksum for c in copies):
            continue
        drive.upload(path, folder, checksum)
        sent += 1
        for damaged in copies:
            drive.bin(damaged["id"])
        there[path.name] = []
    old = [n for n in to_remove(list(there)) if not (backup_dir / n).exists()]
    for name in old:
        for f in there[name]:
            drive.bin(f["id"])
    return f"{plural(sent, 'new copy').replace('copys', 'copies')} sent and checked, {len(there) - len(old)} kept in the '{FOLDER}' folder"
