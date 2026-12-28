#!/usr/bin/env python3
"""Loads one DK backup into the NUC's own (empty) Supabase and proves it matches.

Runs inside the container built from the Dockerfile next to this file, started by
the `dk-data` command. See docs/nuc-data.md.

It can't touch the live project: it isn't given the live passwords, and its
network has no way out to the internet.

  1. Opens the backup and restores it into a throwaway database.
  2. Copies logins, tables, access rules and files into the NUC's database.
  3. Compares every record, access rule and file.
  4. Tries the access rules with a made-up login, then removes it.
"""
import base64
import hashlib
import hmac
import http.client
import io
import json
import os
import secrets
import struct
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import psycopg2
from psycopg2 import sql

from backup import BACKUP_DIR, NAME, SAME_FORMAT, ScratchDatabase, decrypt, fingerprint
from common import BackupError, plural, say, sha256_file

GATEWAY = "http://gateway"
# The parts of the login system worth carrying over. Old sign-ins aren't: the
# NUC signs its own, so each device logs in once more.
LOGIN_TABLES = ["auth.users", "auth.identities", "auth.mfa_factors"]
SKIP = ("schema_migrations", "DEFAULT ACL", "SCHEMA - public", "COMMENT - SCHEMA")


# ---------------------------------------------------------------- databases

def connect(user):
    conn = psycopg2.connect(host="db", user=user, dbname="postgres", password=os.environ["POSTGRES_PASSWORD"])
    conn.autocommit = True
    return conn


def columns(cur, table):
    """Ordinary columns only: generated ones can't be written to."""
    cur.execute("select attname from pg_attribute where attrelid = %s::regclass and attnum > 0 "
                "and not attisdropped and attgenerated = '' order by attnum", (table,))
    return [r[0] for r in cur.fetchall()]


def named(table):
    return sql.Identifier(*table.split(".", 1))


def sums(cur, table, cols):
    """Row count and checksum of the given columns, in the given order."""
    cur.execute(sql.SQL("select count(*), md5(coalesce(string_agg(h, '' order by h collate \"C\"), '')) from "
                        "(select md5(row({})::text) as h from {}) x")
                .format(sql.SQL(", ").join(map(sql.Identifier, cols)), named(table)))
    return cur.fetchone()


def copy_table(old, new, table):
    """Copies the columns both sides have. Returns (columns, columns with data that the new side lacks)."""
    theirs = set(columns(new, table))
    ours = columns(old, table)
    shared, lost = [c for c in ours if c in theirs], []
    for c in ours:
        if c not in theirs:
            old.execute(sql.SQL("select count({}) from {}").format(sql.Identifier(c), named(table)))
            if old.fetchone()[0]:
                lost.append(f"{table}.{c}")
    names, buf = sql.SQL(", ").join(map(sql.Identifier, shared)), io.StringIO()
    old.copy_expert(sql.SQL("copy (select {} from {}) to stdout").format(names, named(table)), buf)
    buf.seek(0)
    new.copy_expert(sql.SQL("copy {} ({}) from stdin").format(named(table), names), buf)
    return shared, lost


def restore_scratch(pg, opened, info):
    """The whole backup in a throwaway database, the same way the nightly check does it."""
    cur = pg.connect().cursor()
    for role in info["roles"]:
        cur.execute("select 1 from pg_roles where rolname = %s", (role,))
        if not cur.fetchone():
            cur.execute(sql.SQL("create role {}").format(sql.Identifier(role)))
    cur.execute("create schema if not exists extensions")
    cur.execute("select name from pg_available_extensions")
    available = {r[0] for r in cur.fetchall()}
    for ext in info["extensions"]:
        if ext in available and ext != "plpgsql":
            cur.execute(sql.SQL("create extension if not exists {} schema extensions cascade").format(sql.Identifier(ext)))
    cur.execute("drop schema public cascade")
    subprocess.run(["pg_restore", "--no-owner", "--no-acl", "-h", str(pg.dir), "-U", "postgres", "-d", "postgres",
                    str(opened / "database.dump")], capture_output=True)
    cur.execute(SAME_FORMAT)
    for table, want in info["tables"].items():
        if fingerprint(cur, *table.split(".", 1)) != want:
            raise BackupError(f"The backup didn't open cleanly: {table} doesn't match its own record.")
    return cur


def restore_part(opened, work, user, wanted):
    """Restores the entries of the backup's contents list that `wanted` picks."""
    dump = str(opened / "database.dump")
    listing = subprocess.run(["pg_restore", "-l", dump], capture_output=True, text=True, check=True).stdout
    lines = [l for l in listing.splitlines() if l and not l.startswith(";") and wanted(l) and not any(s in l for s in SKIP)]
    part = work / "part.txt"
    part.write_text("\n".join(lines) + "\n")
    done = subprocess.run(["pg_restore", "--no-owner", "--single-transaction", "--exit-on-error", "-L", str(part),
                           "-h", "db", "-U", user, "-d", "postgres", dump],
                          env=dict(os.environ, PGPASSWORD=os.environ["POSTGRES_PASSWORD"]), capture_output=True, text=True)
    if done.returncode:
        raise BackupError("Restoring into the NUC's database failed.\n  Details: " + done.stderr.strip()[-1200:])


def rules(cur):
    cur.execute("set search_path = pg_catalog")  # so the rules are written out the same way on both sides
    cur.execute("select schemaname, tablename, policyname, permissive, roles::text, cmd, qual, with_check from pg_policies "
                "where schemaname in ('public', 'storage') order by 1, 2, 3")
    return cur.fetchall()


# ---------------------------------------------------------------- requests, the way the apps make them

def call(method, path, token=None, body=None, headers=None, raw=False):
    """Returns (status, parsed answer), or the plain bytes if raw or not JSON."""
    h = {"apikey": os.environ["ANON_KEY"], "Authorization": "Bearer " + (token or os.environ["ANON_KEY"]), **(headers or {})}
    if body is not None and not isinstance(body, bytes):
        body = json.dumps(body).encode()
        h.setdefault("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(urllib.request.Request(GATEWAY + path, body, h, method=method), timeout=60) as r:
            status, data = r.status, r.read()
    except urllib.error.HTTPError as e:
        status, data = e.code, e.read()
    if raw:
        return status, data
    try:
        return status, json.loads(data)
    except ValueError:
        return status, data


def live_updates_open():
    """Whether the live updates door answers (a websocket)."""
    conn = http.client.HTTPConnection(GATEWAY.removeprefix("http://"), timeout=20)
    try:
        conn.request("GET", "/realtime/v1/websocket?vsn=1.0.0&apikey=" + os.environ["ANON_KEY"], headers={
            "Connection": "Upgrade", "Upgrade": "websocket", "Sec-WebSocket-Version": "13",
            "Sec-WebSocket-Key": base64.b64encode(os.urandom(16)).decode()})
        return conn.getresponse().status == 101
    except OSError:
        return False
    finally:
        conn.close()


def object_path(name):
    bucket, _, rest = name.partition("/")
    return urllib.parse.quote(bucket, safe="") + "/" + urllib.parse.quote(rest, safe="/")


def upload_files(old, new, opened, files):
    service = os.environ["SERVICE_ROLE_KEY"]
    old.execute("select bucket_id || '/' || name, metadata->>'mimetype', metadata->>'cacheControl', owner_id, "
                "created_at, updated_at from storage.objects")
    details = {r[0]: r[1:] for r in old.fetchall()}
    for name, info in files.items():
        mime, cache, owner, created, updated = details[name]
        status, answer = call("POST", "/storage/v1/object/" + object_path(name), service, (opened / "files" / name).read_bytes(),
                              {"Content-Type": mime or "application/octet-stream", "Cache-Control": cache or "no-cache"})
        if status != 200:
            raise BackupError(f"Couldn't store the file {name}: error {status} {answer}")
        new.execute("update storage.objects set owner_id = %s, created_at = %s, updated_at = %s "
                    "where bucket_id || '/' || name = %s", (owner, created, updated, name))
        status, back = call("GET", "/storage/v1/object/authenticated/" + object_path(name), service, raw=True)
        if status != 200 or hashlib.sha256(back).hexdigest() != info["sha256"]:
            raise BackupError(f"The file {name} came back different.")


# ---------------------------------------------------------------- trying the locks

def code_now(secret):
    key = base64.b32decode(secret + "=" * (-len(secret) % 8))
    digest = hmac.new(key, struct.pack(">Q", int(time.time()) // 30), hashlib.sha1).digest()
    start = digest[-1] & 15
    return f"{(struct.unpack('>I', digest[start:start + 4])[0] & 0x7FFFFFFF) % 10**6:06d}"


def try_locks(new, tables, a_file):
    """Every line is something that must be true. Uses a made-up login that is removed afterwards."""
    service, results = os.environ["SERVICE_ROLE_KEY"], []

    def expect(what, ok):
        results.append((what, bool(ok)))

    def rows(table, token=None):
        status, data = call("GET", f"/rest/v1/{table}?select=*", token)
        return len(data) if status == 200 and isinstance(data, list) else 0

    email, password = f"trial-{secrets.token_hex(6)}@example.com", secrets.token_urlsafe(24)
    status, user = call("POST", "/auth/v1/admin/users", service, {"email": email, "password": password, "email_confirm": True})
    if status != 200:
        raise BackupError(f"Couldn't make the made-up login: error {status} {user}")
    uid = user["id"]
    try:
        expect("live updates answer", live_updates_open())
        expect("nobody can see anything without logging in", all(rows(t) == 0 for t in tables))
        status, _ = call("POST", "/auth/v1/signup", None, {"email": "x" + email, "password": password})
        expect("new sign-ups are refused", status >= 400)
        status, login = call("POST", "/auth/v1/token?grant_type=password", None, {"email": email, "password": password})
        expect("logging in with a password works", status == 200)
        first = login.get("access_token")
        expense = {"user_id": uid, "name": "Made-up check", "amount": 1, "frequency": "one-off"}
        status, _ = call("POST", "/rest/v1/expenses", first, expense)
        expect("password alone can't save", status >= 400)

        _, factor = call("POST", "/auth/v1/factors", first, {"factor_type": "totp", "friendly_name": "check"})
        _, challenge = call("POST", f"/auth/v1/factors/{factor['id']}/challenge", first, {})
        status, _ = call("POST", f"/auth/v1/factors/{factor['id']}/verify", first,
                         {"challenge_id": challenge["id"], "code": "000000" if code_now(factor["totp"]["secret"]) != "000000" else "111111"})
        expect("a wrong authenticator code is refused", status >= 400)
        _, challenge = call("POST", f"/auth/v1/factors/{factor['id']}/challenge", first, {})
        status, full = call("POST", f"/auth/v1/factors/{factor['id']}/verify", first,
                            {"challenge_id": challenge["id"], "code": code_now(factor["totp"]["secret"])})
        expect("the right authenticator code works", status == 200)
        token = full.get("access_token")
        status, _ = call("POST", "/rest/v1/expenses", token, expense)
        expect("password and code can save", status == 201)
        expect("password and code can read it back", rows("expenses", token) == 1)
        expect("password alone can't read it", rows("expenses", first) == 0)
        expect("another login can't see your records", all(rows(t, token) == 0 for t in tables if t != "expenses"))

        mine = f"/receipts/{uid}/check.pdf"
        pdf = {"Content-Type": "application/pdf"}
        expect("password alone can't add a file", call("POST", "/storage/v1/object" + mine, first, b"%PDF-1.4 check", pdf)[0] >= 400)
        expect("password and code can add a file", call("POST", "/storage/v1/object" + mine, token, b"%PDF-1.4 check", pdf)[0] == 200)
        expect("a file has no public link", call("GET", "/storage/v1/object/public" + mine)[0] >= 400)
        status, link = call("POST", "/storage/v1/object/sign" + mine, token, {"expiresIn": 60})
        expect("the app can open its own file", status == 200 and call("GET", "/storage/v1" + link["signedURL"])[1] == b"%PDF-1.4 check")
        if a_file:
            expect("another login can't open your files", call("GET", "/storage/v1/object/authenticated/" + object_path(a_file), token)[0] >= 400)
        call("DELETE", "/storage/v1/object" + mine, service)
    finally:
        new.execute("delete from public.expenses where user_id = %s", (uid,))
        call("DELETE", f"/auth/v1/admin/users/{uid}", service)
    new.execute("select count(*) from auth.users where id = %s", (uid,))
    expect("the made-up login has been removed", new.fetchone()[0] == 0)
    return results


# ---------------------------------------------------------------- the run

def load(name):
    cfg = {"ENCRYPTION_PASSWORD": Path("/run/encryption-password").read_text().rstrip("\n")}
    source = BACKUP_DIR / Path(name).name
    if not NAME.match(source.name) or not source.is_file():
        raise BackupError(f"There is no backup called {source.name}. Use: dk-backup list")
    new = connect("supabase_admin").cursor()
    new.execute("select (select count(*) from auth.users) + "
                "(select count(*) from pg_tables where schemaname = 'public')")
    if new.fetchone()[0]:
        raise BackupError("There's already data in the NUC's database, so nothing was loaded. "
                          "To start again with a newer backup: dk-data reload")
    new.execute(SAME_FORMAT)

    with tempfile.TemporaryDirectory(prefix="load-") as tmp:
        work = Path(tmp)
        os.chmod(work, 0o711)  # lets the throwaway database reach its own folder
        opened = work / "opened"
        say(f"1/4 Opening {source.name}...")
        decrypt(cfg, work, source, opened)
        manifest = json.loads((opened / "manifest.json").read_text())
        info, files = manifest["database"], manifest["files"]
        for f, want in files.items():
            if sha256_file(opened / "files" / f) != want["sha256"]:
                raise BackupError(f"The file {f} in the backup is damaged.")

        with ScratchDatabase(work) as pg:
            old = restore_scratch(pg, opened, info)
            say("2/4 Copying logins, tables, access rules and files...")
            shared, lost = {}, []
            new.execute("set session_replication_role = replica")
            for table in LOGIN_TABLES + ["storage.buckets"]:
                shared[table], missing = copy_table(old, new, table)
                lost += missing
            new.execute("set session_replication_role = origin")
            owner = connect("postgres").cursor()
            owner.execute("alter default privileges in schema public revoke all on tables from anon")
            restore_part(opened, work, "postgres", lambda l: " public " in l)
            restore_part(opened, work, "supabase_admin", lambda l: " POLICY storage " in l)
            for table in info["realtime_tables"]:
                new.execute(sql.SQL("alter publication supabase_realtime add table {}").format(named(table)))
            new.execute("notify pgrst, 'reload schema'")
            upload_files(old, new, opened, files)

            say("3/4 Comparing with the backup...")
            wrong = []
            public = [t for t in info["tables"] if t.startswith("public.")]

            def compare_tables():
                for table in public:
                    if fingerprint(new, *table.split(".", 1)) != info["tables"][table]:
                        wrong.append(f"{table} is different")
                for table, cols in shared.items():
                    if sums(old, table, cols) != sums(new, table, cols):
                        wrong.append(f"{table} is different")
            compare_tables()
            old_rules, new_rules = rules(old), rules(new)
            if old_rules != new_rules:
                wrong.append(f"access rules are different ({len(old_rules)} in the backup, {len(new_rules)} here)")
            for table in public:
                new.execute("select relrowsecurity, has_table_privilege('anon', oid, 'select, insert, update, delete') "
                            "from pg_class where oid = %s::regclass", (table,))
                locked, open_to_all = new.fetchone()
                if not locked or open_to_all:
                    wrong.append(f"{table} isn't locked")
            new.execute("select count(*) from storage.objects")
            if new.fetchone()[0] != len(files):
                wrong.append("the number of files is different")
            new.execute("select id from storage.buckets where public")
            wrong += [f"the {b} file store is public" for b, in new.fetchall()]

            say("4/4 Trying the locks with a made-up login...")
            time.sleep(2)  # lets the data service notice the new tables
            checks = try_locks(new, [t[7:] for t in public], next(iter(files), None))
            wrong += [f"this should be true but isn't: {what}" for what, ok in checks if not ok]
            compare_tables()  # nothing of the made-up login may be left behind

            # Supabase can scramble these with a key of its own that a backup can't include.
            old.execute("select count(*) filter (where encrypted_password !~ '^\\$') from auth.users")
            passwords_locked = old.fetchone()[0]
            old.execute("select count(*), count(*) filter (where secret !~ '^[A-Z2-7]+=*$') from auth.mfa_factors where status = 'verified'")
            factors, factors_locked = old.fetchone()

    say("")
    if wrong:
        raise BackupError("The copy isn't right:\n  - " + "\n  - ".join(dict.fromkeys(wrong)))
    say("COPY VERIFIED")
    say(f"  Backup used:      {source.name}")
    say(f"  Logins:           {info['tables']['auth.users']['rows']}")
    for table in public:
        say(f"  {table[7:] + ':':<25} {plural(info['tables'][table]['rows'], 'row')}, identical")
    say(f"  Files:            {len(files)}, identical, stores private")
    say(f"  Access rules:     {len(new_rules)}, identical")
    say(f"  Lock checks:      {len(checks)} of {len(checks)} passed")
    say("  Password:         " + ("NEEDS SETTING AGAIN" if passwords_locked else "carried over"))
    say("  Authenticator:    " + ("none found" if not factors else "NEEDS SETTING UP AGAIN" if factors_locked else "carried over"))
    if lost:
        say("  Note: not carried, this version has no place for: " + ", ".join(lost))


if __name__ == "__main__":
    try:
        load(sys.argv[1])
    except BackupError as e:
        say(f"\nPROBLEM: {e}")
        sys.exit(1)
