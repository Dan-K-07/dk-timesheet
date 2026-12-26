"""Small helpers shared by backup.py and drive.py."""
import hashlib


class BackupError(Exception):
    """A problem worth telling Dan about in plain English."""


def say(text):
    print(text, flush=True)


def plural(n, word):
    return f"{n} {word}{'' if n == 1 else 's'}"


def sha256_file(path):
    with open(path, "rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()
