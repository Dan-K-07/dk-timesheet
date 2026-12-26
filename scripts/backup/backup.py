#!/usr/bin/env python3
"""Backs up the DK Timesheet / DK Jobs Supabase project and proves the copy works.

Runs inside the container built from the Dockerfile next to this file. It is
started by the `dk-backup` command. See docs/backups.md.

The live project is only ever read: the database is read inside a READ ONLY
transaction, and files are only downloaded.

A run:
  1. Dumps every table (including logins) and downloads every uploaded file.
  2. Packs it all into one encrypted file.
  3. Opens that encrypted file again and restores it into a throwaway database
     inside this container, then compares every table and file with the live copy.
  4. Only if everything matches, gives the file its final name and removes
     copies that are past their keep-by date.
  5. If Google Drive is set up (drive.py), sends the encrypted file there too.
"""
import argparse
import http.client
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

import psycopg2
from psycopg2 import sql

import drive
from common import BackupError, plural, say, sha256_file

CONFIG_FILE = Path("/config/settings")
BACKUP_DIR = Path("/backups")
NAME = re.compile(r"^dk-(\d{4}-\d{2}-\d{2})_(\d{6})(-keep)?\.tar\.gpg$")

KEEP_DAYS, KEEP_WEEKS, KEEP_MONTHS = 14, 8, 12
MIN_FREE_BYTES = 5 * 1024**3

# Supabase's own plumbing: rebuilt by Supabase itself and holds none of our data.
SKIP_SCHEMAS = {
    "information_schema", "extensions", "graphql", "graphql_public", "realtime",
    "_realtime", "vault", "pgsodium", "pgsodium_masks", "pgbouncer", "net",
    "supabase_functions", "_analytics", "cron",
}
# If any of these can't be read, the backup is no good.
MUST_HAVE = {
    "auth.users", "auth.identities", "storage.buckets", "storage.objects",
    "public.timesheet_sync", "public.timesheet_documents", "public.expenses",
    "public.jobs_sync",
}
# Makes both databases write values out in exactly the same way for comparing.
SAME_FORMAT = (
    "set timezone = 'UTC'; set datestyle = 'ISO, YMD'; set intervalstyle = 'postgres'; "
    "set bytea_output = 'hex'; set extra_float_digits = 1; set statement_timeout = 0; "
    "set idle_in_transaction_session_timeout = 0; set search_path = pg_catalog;"
)


def read_config():
    cfg = {}
    for line in CONFIG_FILE.read_text().splitlines():
        key, sep, value = line.partition("=")
        if sep:
            cfg[key] = value
    missing = [k for k in ("DB_HOST", "DB_PORT", "DB_USER", "DB_NAME", "DB_PASSWORD",
                           "API_URL", "SECRET_KEY", "ENCRYPTION_PASSWORD") if not cfg.get(k)]
    if missing:
        raise BackupError("Settings are missing: " + ", ".join(missing) + ". Run the installer again.")
    return cfg


# ---------------------------------------------------------------- database

def connect_live(cfg):
    try:
        conn = psycopg2.connect(
            host=cfg["DB_HOST"], port=cfg["DB_PORT"], user=cfg["DB_USER"], dbname=cfg["DB_NAME"],
            password=cfg["DB_PASSWORD"], sslmode=cfg.get("DB_SSLMODE", "require"), connect_timeout=20)
    except psycopg2.OperationalError as e:
        raise BackupError("Couldn't sign in to the live database. Check the database password "
                          f"and connection string.\n  Details: {str(e).strip()}") from None
    conn.set_session(isolation_level="REPEATABLE READ", readonly=True)
    return conn


def find_tables(cur):
    """Every ordinary table in the schemas we back up, and whether we may read it."""
    cur.execute("""
        select n.nspname, c.relname, has_table_privilege(c.oid, 'SELECT')
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where c.relkind in ('r', 'p') and n.nspname !~ '^pg_' and n.nspname <> all(%s)
          and has_schema_privilege(n.oid, 'USAGE')
        order by 1, 2""", (list(SKIP_SCHEMAS),))
    return cur.fetchall()


def fingerprint(cur, schema, table):
    """Row count plus a checksum of every value in the table."""
    cur.execute(sql.SQL(
        "select count(*), coalesce(md5(string_agg(h, '' order by h collate \"C\")), '') "
        "from (select md5(t::text) as h from {}.{} t) x"
    ).format(sql.Identifier(schema), sql.Identifier(table)))
    rows, checksum = cur.fetchone()
    return {"rows": rows, "checksum": checksum}


def count_policies(cur, schemas):
    cur.execute("select count(*) from pg_policies where schemaname = any(%s)", (schemas,))
    return cur.fetchone()[0]


def dump_database(cfg, work):
    conn = connect_live(cfg)
    try:
        cur = conn.cursor()
        cur.execute(SAME_FORMAT)
        cur.execute("select current_setting('server_version_num')::int / 10000, current_setting('server_version')")
        major, version = cur.fetchone()
        client = int(re.search(r"(\d+)\.", subprocess.check_output(["pg_dump", "--version"], text=True)).group(1))
        if major > client:
            raise BackupError(f"Supabase now runs Postgres {major} but this backup tool is for {client}. "
                              "Its Dockerfile needs updating.")

        found = find_tables(cur)
        readable = [(s, t) for s, t, ok in found if ok]
        unreadable = [f"{s}.{t}" for s, t, ok in found if not ok]
        missing = MUST_HAVE - {f"{s}.{t}" for s, t in readable}
        blocked = [t for t in unreadable if not t.startswith(("auth.", "storage."))]
        if missing or blocked:
            raise BackupError("These tables can't be read: " + ", ".join(sorted(missing | set(blocked))))
        schemas = sorted({s for s, _ in readable})

        # Everything below sees the database at this one instant, even if the
        # apps save something while the backup is running.
        cur.execute("select pg_export_snapshot()")
        snapshot = cur.fetchone()[0]
        tables = {f"{s}.{t}": fingerprint(cur, s, t) for s, t in readable}
        cur.execute("select bucket_id, name, (metadata->>'size')::bigint, id::text, version "
                    "from storage.objects order by 1, 2")
        objects = [dict(zip(("bucket", "name", "size", "id", "version"), r)) for r in cur.fetchall()]
        cur.execute("select id, public from storage.buckets order by 1")
        buckets = {b: {"public": p} for b, p in cur.fetchall()}
        policies = count_policies(cur, schemas)
        cur.execute("select rolname from pg_roles where rolname !~ '^pg_' order by 1")
        roles = [r[0] for r in cur.fetchall()]
        cur.execute("select extname from pg_extension order by 1")
        extensions = [r[0] for r in cur.fetchall()]
        cur.execute("select schemaname || '.' || tablename from pg_publication_tables "
                    "where pubname = 'supabase_realtime' order by 1")
        realtime = [r[0] for r in cur.fetchall()]
        cur.execute("select d.storage_path from public.timesheet_documents d where not exists "
                    "(select 1 from storage.objects o where o.bucket_id = 'documents' and o.name = d.storage_path)")
        lost = [r[0] for r in cur.fetchall()]

        cmd = ["pg_dump", "--format=custom", "--no-password", f"--snapshot={snapshot}",
               f"--file={work / 'database.dump'}",
               "-h", cfg["DB_HOST"], "-p", cfg["DB_PORT"], "-U", cfg["DB_USER"], "-d", cfg["DB_NAME"]]
        cmd += [f'--schema="{s}"' for s in schemas]
        cmd += [f'--exclude-table="{t.split(".", 1)[0]}"."{t.split(".", 1)[1]}"' for t in unreadable]
        env = dict(os.environ, PGPASSWORD=cfg["DB_PASSWORD"], PGSSLMODE=cfg.get("DB_SSLMODE", "require"),
                   PGCONNECT_TIMEOUT="20")
        done = subprocess.run(cmd, env=env, capture_output=True, text=True)
        if done.returncode:
            raise BackupError("Copying the database failed.\n  Details: " + done.stderr.strip()[-1500:])
    finally:
        conn.close()
    return {
        "postgres_version": version, "schemas": schemas, "tables": tables, "not_readable": unreadable,
        "policies": policies, "roles": roles, "extensions": extensions, "realtime_tables": realtime,
        "buckets": buckets, "document_records_without_a_file": lost,
    }, objects


# ---------------------------------------------------------------- files

class NoRedirect(urllib.request.HTTPRedirectHandler):
    """Never follow a redirect: it would send the secret key to another address."""
    def redirect_request(self, *args, **kwargs):
        return None


def safe_path(root, *parts):
    path = root.joinpath(*parts)
    if any(p in ("", ".", "..") for part in parts for p in part.split("/")):
        raise BackupError(f"A stored file has an unsafe name: {'/'.join(parts)}")
    return path


def storage_request(cfg, path):
    headers = {"apikey": cfg["SECRET_KEY"], "User-Agent": "backup-script/1"}
    if cfg["SECRET_KEY"].startswith("eyJ"):  # older style service_role key
        headers["Authorization"] = "Bearer " + cfg["SECRET_KEY"]
    return urllib.request.Request(cfg["API_URL"].rstrip("/") + "/storage/v1/" + path, headers=headers)


def check_key(opener, cfg, buckets):
    """A wrong key looks like missing files later on, so test it first."""
    seen, problem = set(), "the key can't see the file stores"
    try:
        with opener.open(storage_request(cfg, "bucket"), timeout=60) as res:
            seen = {b["id"] for b in json.load(res)}
    except urllib.error.HTTPError as e:
        problem = f"error {e.code}"
    except (OSError, ValueError, http.client.HTTPException) as e:
        raise BackupError(f"Couldn't reach Supabase's file store.\n  Details: {e}") from None
    if not set(buckets) <= seen:
        raise BackupError("Supabase didn't accept the secret key for reading files. Check it was copied in full, "
                          f"and that it's the secret key, not the publishable one.\n  Details: {problem}")


def download(opener, cfg, obj, target):
    path = "object/" + urllib.parse.quote(obj["bucket"], safe="") + "/" + urllib.parse.quote(obj["name"], safe="/")
    problem = ""
    for attempt in range(4):
        if attempt:
            time.sleep(2 ** attempt)
        try:
            with opener.open(storage_request(cfg, path), timeout=60) as res, open(target, "wb") as out:
                shutil.copyfileobj(res, out)
            size = target.stat().st_size
            if obj["size"] is None or size == obj["size"]:
                return True
            problem = f"got {size} bytes, expected {obj['size']}"
        except urllib.error.HTTPError as e:
            body = e.read(500).decode("utf-8", "replace")
            if e.code == 404 or "not_found" in body.lower() or '"404"' in body:
                target.unlink(missing_ok=True)
                return False
            problem = f"error {e.code}"
        except (OSError, http.client.HTTPException) as e:
            problem = str(e)
    raise BackupError(f"Couldn't download a file from '{obj['bucket']}' ({obj['name']}): {problem}")


def still_there(cfg, objects):
    conn = connect_live(cfg)
    try:
        cur = conn.cursor()
        cur.execute("select id::text from storage.objects where id = any(%s::uuid[])", ([o["id"] for o in objects],))
        ids = {r[0] for r in cur.fetchall()}
        return [o for o in objects if o["id"] in ids]
    finally:
        conn.close()


def download_files(cfg, buckets, objects, work):
    opener = urllib.request.build_opener(NoRedirect)
    check_key(opener, cfg, buckets)
    files, gone = {}, []
    for obj in objects:
        target = safe_path(work / "files", obj["bucket"], obj["name"])
        target.parent.mkdir(parents=True, exist_ok=True)
        if download(opener, cfg, obj, target):
            files[f"{obj['bucket']}/{obj['name']}"] = {"size": target.stat().st_size, "sha256": sha256_file(target)}
        else:
            gone.append(obj)
    # A file you delete while the backup runs is fine. One that is still listed but can't be fetched is not.
    broken = still_there(cfg, gone) if gone else []
    if broken:
        raise BackupError("These files are listed in Supabase but can't be downloaded: "
                          + ", ".join(f"{o['bucket']}/{o['name']}" for o in broken))
    return files, [f"{o['bucket']}/{o['name']}" for o in gone]


# ---------------------------------------------------------------- encryption

def gpg(cfg, scratch, args, **kwargs):
    home = scratch / "gpg"
    home.mkdir(mode=0o700, exist_ok=True)
    secret = home / "pass"
    secret.touch(mode=0o600)
    secret.write_text(cfg["ENCRYPTION_PASSWORD"])
    return subprocess.Popen(["gpg", "--homedir", str(home), "--batch", "--quiet", "--no-tty", "--pinentry-mode",
                             "loopback", "--passphrase-file", str(secret), *args], stderr=subprocess.PIPE, **kwargs)


def encrypt(cfg, scratch, work, target):
    with open(target, "wb") as out:
        os.chmod(target, 0o600)
        proc = gpg(cfg, scratch, ["--symmetric", "--cipher-algo", "AES256", "--s2k-digest-algo", "SHA512",
                                  "--s2k-count", "65011712", "--compress-algo", "none", "--output", "-"],
                   stdin=subprocess.PIPE, stdout=out)
        try:
            with tarfile.open(fileobj=proc.stdin, mode="w|") as tar:
                for item in sorted(work.iterdir()):
                    tar.add(item, arcname=item.name)
            proc.stdin.close()
        except BrokenPipeError:
            pass
        err = proc.stderr.read().decode()
        if proc.wait():
            raise BackupError("Encrypting the backup failed (is the disk full?).\n  Details: " + err.strip())
        os.fsync(out.fileno())


def decrypt(cfg, scratch, source, target):
    target.mkdir(parents=True, exist_ok=True)
    proc = gpg(cfg, scratch, ["--decrypt", "--output", "-", str(source)], stdout=subprocess.PIPE)
    problem = None
    try:
        with tarfile.open(fileobj=proc.stdout, mode="r|") as tar:
            tar.extractall(target, filter="data")
        while proc.stdout.read(1 << 20):
            pass
    except (tarfile.TarError, OSError) as e:
        problem = e
        proc.stdout.close()
    err = proc.stderr.read().decode()
    if proc.wait() or problem:
        raise BackupError("The backup file couldn't be opened: wrong encryption password, or a damaged file.\n"
                          f"  Details: {err.strip() or problem}")


# ---------------------------------------------------------------- test restore

class ScratchDatabase:
    """A throwaway Postgres inside this container. It has no network address."""

    def __init__(self, scratch):
        self.dir = scratch / "pg"

    def _pg(self, *cmd):
        done = subprocess.run(["gosu", "postgres", *cmd],
                              stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
        if done.returncode:
            raise BackupError("The test database wouldn't start.\n  Details: " + done.stderr.strip()[-800:])

    def __enter__(self):
        self.dir.mkdir()
        shutil.chown(self.dir, "postgres", "postgres")
        self._pg("initdb", "-D", f"{self.dir}/data", "-U", "postgres", "-E", "UTF8", "--locale=C.UTF-8", "--auth=trust")
        self._pg("pg_ctl", "-D", f"{self.dir}/data", "-w", "-l", f"{self.dir}/log", "-o",
                 f"-c listen_addresses='' -k {self.dir} -c fsync=off", "start")
        return self

    def __exit__(self, *_):
        subprocess.run(["gosu", "postgres", "pg_ctl", "-D",
                        f"{self.dir}/data", "-m", "immediate", "stop"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    def connect(self):
        conn = psycopg2.connect(host=str(self.dir), user="postgres", dbname="postgres")
        conn.autocommit = True
        return conn


def check_restore(cfg, scratch, archive):
    """Opens the finished backup file, restores it and compares it with what was live."""
    opened = scratch / "restored"
    decrypt(cfg, scratch, archive, opened)
    manifest = json.loads((opened / "manifest.json").read_text())

    for name, info in manifest["files"].items():
        path = opened / "files" / name
        if not path.is_file() or sha256_file(path) != info["sha256"]:
            raise BackupError(f"Test restore: the file {name} is missing or damaged.")

    db = manifest["database"]
    with ScratchDatabase(scratch) as pg:
        conn = pg.connect()
        cur = conn.cursor()
        for role in db["roles"]:
            cur.execute("select 1 from pg_roles where rolname = %s", (role,))
            if not cur.fetchone():
                cur.execute(sql.SQL("create role {}").format(sql.Identifier(role)))
        cur.execute("create schema if not exists extensions")
        cur.execute("select name from pg_available_extensions")
        available = {r[0] for r in cur.fetchall()}
        for ext in db["extensions"]:
            if ext in available and ext != "plpgsql":
                cur.execute(sql.SQL("create extension if not exists {} schema extensions cascade").format(sql.Identifier(ext)))
        cur.execute("drop schema public cascade")
        done = subprocess.run(["pg_restore", "--no-owner", "--no-acl", "-h", str(pg.dir), "-U", "postgres",
                               "-d", "postgres", str(opened / "database.dump")], capture_output=True, text=True)
        restore_notes = done.stderr.strip()
        cur.execute(SAME_FORMAT)
        wrong = []
        for name, live in db["tables"].items():
            schema, table = name.split(".", 1)
            try:
                copy = fingerprint(cur, schema, table)
            except psycopg2.Error:
                wrong.append(f"{name} is missing")
                continue
            if copy != live:
                wrong.append(f"{name}: live had {plural(live['rows'], 'row')}, copy has {copy['rows']}, or the contents differ")
        policies = count_policies(cur, db["schemas"])
        if policies != db["policies"]:
            wrong.append(f"access rules: live had {db['policies']}, copy has {policies}")
        conn.close()
    if wrong:
        raise BackupError("The test restore doesn't match the live data:\n  - " + "\n  - ".join(wrong)
                          + (f"\n  Details: {restore_notes[-1500:]}" if restore_notes else ""))
    return manifest, restore_notes


# ---------------------------------------------------------------- keeping and removing

def to_remove(names):
    """Which backup files are past their keep-by date. Newest first; '-keep' files always stay."""
    dated = []
    for n in names:
        m = NAME.match(n)
        if m and not m.group(3):
            dated.append((datetime.strptime(m.group(1) + m.group(2), "%Y-%m-%d%H%M%S"), n))
    dated.sort(reverse=True)
    keep = set()
    for period, limit in ((lambda d: d.date(), KEEP_DAYS), (lambda d: d.isocalendar()[:2], KEEP_WEEKS),
                          (lambda d: (d.year, d.month), KEEP_MONTHS)):
        seen = set()
        for when, name in dated:
            key = period(when)
            if key not in seen and len(seen) < limit:
                seen.add(key)
                keep.add(name)
    return [n for _, n in dated if n not in keep]


def run(keep):
    cfg = read_config()
    for old in BACKUP_DIR.glob("*.partial"):  # left by a run that was cut off
        old.unlink()
    if shutil.disk_usage(BACKUP_DIR).free < MIN_FREE_BYTES:
        raise BackupError("Less than 5 GB is free on the NUC, so no backup was made.")
    started = datetime.now(timezone.utc)
    with tempfile.TemporaryDirectory(prefix="backup-") as tmp:
        scratch = Path(tmp)
        os.chmod(scratch, 0o711)  # lets the scratch database reach its own folder
        work = scratch / "work"
        work.mkdir(mode=0o700)
        say("1/4 Copying the database and logins (read only)...")
        database, objects = dump_database(cfg, work)
        total = sum(o["size"] or 0 for o in objects)
        if shutil.disk_usage(BACKUP_DIR).free < MIN_FREE_BYTES + 3 * total:
            raise BackupError("There isn't enough free space on the NUC for this backup.")
        say(f"2/4 Downloading {plural(len(objects), 'uploaded file')} ({total / 1e6:.1f} MB)...")
        (work / "files").mkdir()
        files, deleted = download_files(cfg, database["buckets"], objects, work)
        manifest = {"made_at": started.isoformat(timespec="seconds"), "database": database, "files": files,
                    "deleted_during_backup": deleted}
        (work / "manifest.json").write_text(json.dumps(manifest, indent=1))
        say("3/4 Encrypting...")
        name = started.strftime("dk-%Y-%m-%d_%H%M%S") + ("-keep" if keep else "") + ".tar.gpg"
        partial = BACKUP_DIR / (name + ".partial")
        encrypt(cfg, scratch, work, partial)
        shutil.rmtree(work)
        say("4/4 Test restore into a throwaway database, comparing every record and file...")
        try:
            manifest, notes = check_restore(cfg, scratch, partial)
        except BackupError:
            partial.unlink(missing_ok=True)
            raise
        final = BACKUP_DIR / name
        partial.rename(final)
    for old in to_remove([p.name for p in BACKUP_DIR.iterdir()]):
        (BACKUP_DIR / old).unlink()
    report(manifest, final, notes)
    if drive.is_set_up():
        send_to_drive()


def send_to_drive():
    try:
        say("  Google Drive:    " + drive.send(BACKUP_DIR, NAME, to_remove))
    except BackupError as e:
        raise BackupError(f"The backup on the NUC is fine, but the Google Drive copy failed.\n  Details: {e}") from None


def report(manifest, final, notes):
    tables = manifest["database"]["tables"]
    say("")
    say("BACKUP VERIFIED")
    say(f"  Date:            {manifest['made_at'].replace('T', ' ').replace('+00:00', ' UTC')}")
    say(f"  File:            {final.name} ({final.stat().st_size / 1e6:.1f} MB, encrypted)")
    say(f"  Logins:          {tables['auth.users']['rows']}")
    for name, info in tables.items():
        if name.startswith("public."):
            say(f"  {name[7:] + ':':<24} {plural(info['rows'], 'row')}")
    for bucket in manifest["database"]["buckets"]:
        n = sum(1 for f in manifest["files"] if f.startswith(bucket + "/"))
        say(f"  Files, {bucket + ':':<17} {n}")
    say(f"  Tables compared: {len(tables)}, all identical to live")
    say(f"  Access rules:    {manifest['database']['policies']}, all present")
    if manifest["database"]["not_readable"]:
        say("  Not copied (Supabase's own housekeeping): " + ", ".join(manifest["database"]["not_readable"]))
    if manifest["deleted_during_backup"]:
        say(f"  Note: {plural(len(manifest['deleted_during_backup']), 'file')} deleted while the backup ran.")
    lost = manifest["database"]["document_records_without_a_file"]
    if lost:
        say(f"  Note: {plural(len(lost), 'timesheet document')} listed in the app with no file in Supabase (already missing before this backup).")
    if notes:
        say("  Note: messages from the test restore (all data still matched):")
        for line in notes.splitlines()[:12]:
            say("    " + line)


def main():
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("run")
    p.add_argument("--keep", action="store_true")
    sub.add_parser("drive")
    p = sub.add_parser("check")
    p.add_argument("name")
    p = sub.add_parser("open")
    p.add_argument("name")
    args = parser.parse_args()
    try:
        if args.cmd == "run":
            run(args.keep)
            return
        if args.cmd == "drive":
            drive.connect()
            send_to_drive()
            return
        source = BACKUP_DIR / Path(args.name).name
        if not source.is_file():
            raise BackupError(f"There is no backup called {source.name}. Use: dk-backup list")
        cfg = read_config()
        with tempfile.TemporaryDirectory(prefix="backup-") as tmp:
            os.chmod(tmp, 0o711)
            if args.cmd == "check":
                manifest, notes = check_restore(cfg, Path(tmp), source)
                report(manifest, source, notes)
            else:
                decrypt(cfg, Path(tmp), source, Path("/out"))
                say("Opened. It is NOT encrypted now, so delete the folder when you've finished with it.")
    except BackupError as e:
        say(f"\nBACKUP PROBLEM: {e}")
        sys.exit(1)


if __name__ == "__main__":
    main()
