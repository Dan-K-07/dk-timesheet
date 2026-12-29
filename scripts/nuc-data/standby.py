#!/usr/bin/env python3
"""Keeps the standby (a hosted Supabase project) in step with the NUC, and hands back.

  setup       makes an empty project match the NUC, and puts the switch on both sides
  run         for ever: checks who is in charge every 30 seconds, copies every 15 minutes
  copy        one copy now
  status      who is in charge and when the last copy was
  hand-back   brings changes made on the standby back to the NUC

The rule: only the side in charge accepts changes (switch.sql). The standby's
own database holds that fact, so it can be changed while the NUC is down.
See docs/standby.md.
"""
import http.client
import io
import json
import os
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

import psycopg2
from psycopg2 import sql

from backup import SAME_FORMAT, NoRedirect
from common import BackupError, plural, say
from load import LOGIN_TABLES, columns, copy_table, named

TABLES = {"public.timesheet_sync": "user_id", "public.timesheet_documents": "id",
          "public.expenses": "id", "public.jobs_sync": "user_id"}
CONFIG = Path("/run/standby")
STATE = Path("/state")             # what the last copy held, to spot changes made since
HANDBACKS = Path("/handbacks")
EVERY = int(os.environ.get("COPY_SECONDS", "900"))
CHECK = int(os.environ.get("CHECK_SECONDS", "30"))


class Side:
    """One end: its database and its file store."""

    def __init__(self, name, api, key, **login):
        self.name, self.api, self.key, self.login, self.conn = name, api.rstrip("/"), key, login, None

    def cursor(self):
        """A working connection, made again if the last one was lost. Every statement is its own change unless begun."""
        if self.conn is None or self.conn.closed:
            try:
                # If the line goes dead, both ends give up within a minute, so nothing stays locked.
                self.conn = psycopg2.connect(connect_timeout=15, keepalives_idle=10, keepalives_interval=5,
                                             keepalives_count=2, tcp_user_timeout=20000, **self.login)
            except psycopg2.OperationalError as e:
                raise BackupError(f"Couldn't sign in to {self.name}.\n  Details: {str(e).strip()}") from None
            self.conn.autocommit = True
            cur = self.conn.cursor()
            cur.execute(SAME_FORMAT)
            cur.execute("set idle_in_transaction_session_timeout = '60s'; set statement_timeout = '60s'")
        return self.conn.cursor()

    def drop(self):
        try:
            if self.conn:
                self.conn.close()
        except psycopg2.Error:
            pass
        self.conn = None

    def one(self, query, args=()):
        cur = self.cursor()
        cur.execute(query, args)
        return cur.fetchone()

    def call(self, method, path, body=None, headers=None):
        h = {"apikey": self.key, "User-Agent": "standby-copy/1", **(headers or {})}
        if self.key.startswith("eyJ"):
            h["Authorization"] = "Bearer " + self.key
        req = urllib.request.Request(self.api + "/storage/v1/" + path, body, h, method=method)
        try:
            with urllib.request.build_opener(NoRedirect).open(req, timeout=120) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            raise BackupError(f"{self.name} refused a file request ({method} {path.split('?')[0]}): error {e.code}") from None
        except (OSError, http.client.HTTPException) as e:
            raise BackupError(f"Couldn't reach the files on {self.name}.\n  Details: {e}") from None

    def files(self):
        cur = self.cursor()
        cur.execute("select bucket_id || '/' || name, (metadata->>'size')::bigint, metadata->>'mimetype' from storage.objects")
        return {name: [size, mime] for name, size, mime in cur.fetchall()}


def nuc():
    return Side("the NUC", os.environ.get("NUC_API", "http://gateway"), os.environ["SERVICE_ROLE_KEY"], host=os.environ.get("NUC_DB", "db"),
                user="supabase_admin", dbname="postgres", password=os.environ["POSTGRES_PASSWORD"])


def standby():
    cfg = dict(line.split("=", 1) for line in CONFIG.read_text().splitlines() if "=" in line)
    if not all(cfg.get(k) for k in ("DB_HOST", "DB_PORT", "DB_USER", "DB_NAME", "DB_PASSWORD", "API_URL", "SECRET_KEY")):
        raise BackupError("The standby's settings are incomplete. Use: dk-data standby --new-settings")
    live = os.environ.get("LIVE_PROJECT", "")
    if os.environ.get("TRIAL_COPY") == "1" and (not live or live in cfg["API_URL"] or live in cfg["DB_USER"]):
        raise BackupError("The NUC holds a trial copy, so it must never write to the live project. Nothing was done.")
    return Side("the standby", cfg["API_URL"], cfg["SECRET_KEY"], host=cfg["DB_HOST"], port=cfg["DB_PORT"], user=cfg["DB_USER"],
                dbname=cfg["DB_NAME"], password=cfg["DB_PASSWORD"], sslmode=cfg.get("DB_SSLMODE", "require"))


# ---------------------------------------------------------------- tables

def shape(side, table):
    return columns(side.cursor(), table)


def read_tables(side, cols):
    """Every table's contents as text, all from the same instant."""
    out, cur = {}, side.cursor()
    cur.execute("begin isolation level repeatable read read only")
    try:
        for table, key in TABLES.items():
            out[table] = read_table(cur, table, key, cols[table])
    finally:
        cur.execute("rollback")
    return out


def read_table(cur, table, key, cols):
    buf = io.BytesIO()
    cur.copy_expert(sql.SQL("copy (select {} from {} order by {}) to stdout").format(
        sql.SQL(", ").join(map(sql.Identifier, cols)), named(table), sql.Identifier(key)), buf)
    return buf.getvalue()


def write_tables(side, data, cols, wanted, also=None):
    """Replaces the four tables in one go, and only if `wanted` still says who is in charge.
    Returns False, changing nothing, if it doesn't. The lock makes a switch wait its turn."""
    cur = side.cursor()
    cur.execute("begin")
    try:
        cur.execute("select in_charge from public.standby_switch for update")
        if cur.fetchone()[0] != wanted:
            cur.execute("rollback")
            return False
        for table, key in TABLES.items():
            if read_table(cur, table, key, cols[table]) == data[table]:
                continue
            cur.execute(sql.SQL("delete from {}").format(named(table)))
            cur.copy_expert(sql.SQL("copy {} ({}) from stdin").format(
                named(table), sql.SQL(", ").join(map(sql.Identifier, cols[table]))), io.BytesIO(data[table]))
            if read_table(cur, table, key, cols[table]) != data[table]:
                raise BackupError(f"{table} came out different on {side.name}, so the copy was undone.")
        if also:
            cur.execute(also)
        cur.execute("commit")
        return True
    except BaseException:
        if not side.conn.closed:
            side.conn.cursor().execute("rollback")
        raise


def check_shapes(a, b):
    cols = {t: shape(a, t) for t in TABLES}
    for t in TABLES:
        if sorted(cols[t]) != sorted(shape(b, t)):
            raise BackupError(f"{t} isn't laid out the same on both sides. The standby needs the same database change as the NUC.")
    return cols


# ---------------------------------------------------------------- files

def file_path(name):
    bucket, _, rest = name.partition("/")
    return "object/" + urllib.parse.quote(bucket, safe="") + "/" + urllib.parse.quote(rest, safe="/")


def send_files(source, target, have, there):
    """Adds the files the target lacks. Files are never changed once uploaded, so name and size are enough."""
    sent = 0
    for name, (size, mime) in have.items():
        if name in there and there[name][0] == size:
            continue
        path = file_path(name)
        data = source.call("GET", path.replace("object/", "object/authenticated/", 1))
        target.call("POST", path, data, {"Content-Type": mime or "application/octet-stream", "x-upsert": "true"})
        if target.call("GET", path.replace("object/", "object/authenticated/", 1)) != data:
            raise BackupError(f"The file {name} came back different from {target.name}.")
        sent += 1
    return sent


def remove_files(target, names):
    for name in names:
        target.call("DELETE", file_path(name))


# ---------------------------------------------------------------- the last copy

def save_last(data, files):
    STATE.mkdir(exist_ok=True)
    for table, content in data.items():
        write(STATE / (table + ".copy"), content)
    write(STATE / "files.json", json.dumps(files).encode())


def write(path, content):
    part = path.with_suffix(path.suffix + ".new")
    part.write_bytes(content)
    part.replace(path)


def last_copy():
    if not (STATE / "files.json").exists():
        return None, {}
    return {t: (STATE / (t + ".copy")).read_bytes() for t in TABLES}, json.loads((STATE / "files.json").read_text())


# ---------------------------------------------------------------- everyday work

def online():
    """Is the NUC's own internet connection working?"""
    try:
        socket.create_connection(("one.one.one.one", 443), timeout=8).close()
        return True
    except OSError:
        return False


def set_nuc(main, in_charge, heard=True):
    main.cursor().execute("update public.standby_switch set side = 'nuc', in_charge = %s, checked_at = case when %s then now() end, "
                          "changed_at = case when in_charge = %s then changed_at else now() end", (in_charge, heard, in_charge))


def check_in_charge(main, other):
    """Tells the NUC what the standby says. Returns who is in charge, or None if the standby can't be reached."""
    try:
        who = other.one("select in_charge from public.standby_switch")[0]
    except (BackupError, psycopg2.Error, TypeError):
        other.drop()
        if not online():
            # Cut off: someone may be switching the standby on right now, so stop
            # accepting changes until we've asked. Nobody can reach the NUC anyway.
            main.cursor().execute("update public.standby_switch set checked_at = null")
        return None
    set_nuc(main, who)
    return who


def copy_across(main, other):
    """The NUC's tables and files to the standby. Returns what it did, or None if the standby is in charge."""
    cols = check_shapes(main, other)
    data, have = read_tables(main, cols), main.files()
    before, sent_before = last_copy()
    there = other.files()
    sent = send_files(main, other, have, there)
    gone = [n for n in there if n not in have and n in sent_before]
    changed = data != before
    if not write_tables(other, data, cols, "nuc", "update public.standby_switch set copied_at = now()"):
        return None
    remove_files(other, gone)
    save_last(data, have)
    return ("tables updated" if changed else "nothing new in the tables") + f", {plural(sent, 'file')} sent, {len(gone)} removed"


def run():
    main, other, next_copy, said = nuc(), standby(), 0, None
    while True:
        try:
            who = check_in_charge(main, other)
            if who != said:
                say(f"{datetime.now(timezone.utc):%d %b %H:%M} In charge: {who or 'unknown, the standby can’t be reached'}")
                said = who
            if who == "nuc" and time.time() >= next_copy:
                next_copy = time.time() + EVERY
                done = copy_across(main, other)
                say(f"{datetime.now(timezone.utc):%d %b %H:%M} Copy: {done or 'left alone, the standby is in charge'}")
        except (BackupError, psycopg2.Error, OSError) as e:
            say(f"{datetime.now(timezone.utc):%d %b %H:%M} PROBLEM: {str(e).strip()}")
            main.drop(), other.drop()
            next_copy = min(next_copy, time.time() + 60)
        time.sleep(CHECK)


# ---------------------------------------------------------------- setting up

def put_switch(side, which):
    text = Path("/app/switch.sql").read_text().replace(":'side'", f"'{which}'")
    side.cursor().execute(text)


def build_empty(main, other):
    """An empty project gets the NUC's logins, tables, access rules and file stores."""
    say("  The project is empty, so it's being given the same logins, tables and rules as the NUC...")
    cur, old = other.cursor(), main.cursor()
    cur.execute("select count(*) from auth.users")
    if cur.fetchone()[0]:
        raise BackupError("The project has logins but none of the apps' tables. Use a new, empty project.")
    cur.execute("begin")
    try:
        cur.execute("set local session_replication_role = replica")
        for table in LOGIN_TABLES + ["storage.buckets"]:
            _, lost = copy_table(old, cur, table)
            if lost:
                say("  Note: not carried, this version has no place for: " + ", ".join(lost))
        cur.execute("set local session_replication_role = origin")
        cur.execute("alter default privileges in schema public revoke all on tables from anon")
        cur.execute("commit")
    except BaseException:
        if not other.conn.closed:
            other.conn.cursor().execute("rollback")
        raise

    def dump(*args):
        env = dict(os.environ, PGPASSWORD=main.login["password"])
        return subprocess.run(["pg_dump", "-Fc", "--schema-only", "--no-owner", "-h", main.login["host"], "-U", main.login["user"], "-f", "/tmp/part.dump",
                               *args, "postgres"], env=env, capture_output=True, text=True)

    login = other.login
    env = dict(os.environ, PGPASSWORD=login["password"], PGSSLMODE=login["sslmode"])
    for args, wanted in ((["-n", "public"], lambda l: "SCHEMA - public" not in l and "DEFAULT ACL" not in l and "standby_" not in l
                          and "can_save" not in l and "Only the side" not in l),
                         (["-t", "storage.objects"], lambda l: " POLICY storage " in l and "Only the side" not in l)):
        done = dump(*args)
        if done.returncode:
            raise BackupError("Couldn't read the NUC's tables.\n  Details: " + done.stderr.strip()[-800:])
        lines = subprocess.run(["pg_restore", "-l", "/tmp/part.dump"], capture_output=True, text=True, check=True).stdout.splitlines()
        Path("/tmp/part.txt").write_text("\n".join(l for l in lines if l and not l.startswith(";") and wanted(l)) + "\n")
        done = subprocess.run(["pg_restore", "--no-owner", "--single-transaction", "--exit-on-error", "-L", "/tmp/part.txt", "-h", login["host"],
                               "-p", login["port"], "-U", login["user"], "-d", login["dbname"], "/tmp/part.dump"], env=env, capture_output=True, text=True)
        if done.returncode:
            raise BackupError("Building the tables failed. Delete the practice project and start with a new one.\n  Details: " + done.stderr.strip()[-1200:])
    old.execute("select schemaname || '.' || tablename from pg_publication_tables where pubname = 'supabase_realtime'")
    for table, in old.fetchall():
        cur.execute(sql.SQL("alter publication supabase_realtime add table {}").format(named(table)))


def setup():
    main, other = nuc(), standby()
    if other.one("select to_regclass('public.standby_switch')")[0] and other.one("select in_charge from public.standby_switch")[0] != "nuc":
        raise BackupError("The standby is in charge at the moment. Hand back first: dk-data hand-back")
    say("1/3 Checking the project...")
    found = [t for t in TABLES if other.one("select to_regclass(%s)", (t,))[0]]
    if not found:
        build_empty(main, other)
    elif len(found) != len(TABLES):
        raise BackupError("The project has only some of the apps' tables. Use a new, empty project.")
    say("2/3 Putting the switch on both sides...")
    put_switch(other, "standby")
    put_switch(main, "nuc")
    say("3/3 Making the first copy and comparing it...")
    set_nuc(main, "nuc")
    say("  " + str(copy_across(main, other)))
    for query, what in (("select count(*) from pg_policies where schemaname in ('public', 'storage')", "access rules"),
                        ("select md5(coalesce(string_agg(id::text, ',' order by id), '')) from auth.users", "logins")):
        if main.one(query) != other.one(query):
            raise BackupError(f"The {what} aren't the same on both sides.")
    loose = other.one("select string_agg(c.relname, ', ') from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' "
                      "and (not c.relrowsecurity or has_table_privilege('anon', c.oid, 'select, insert, update, delete'))")[0]
    if loose:
        raise BackupError(f"These tables on the standby aren't locked: {loose}")
    say("\nSTANDBY READY. It holds the same tables, files, logins and access rules as the NUC, and is view only.")


def status():
    main = nuc()
    row = main.one("select in_charge, checked_at, public.can_save() from public.standby_switch")
    say(f"The NUC accepts changes: {'yes' if row[2] else 'NO'} (last checked with the standby {row[1] and row[1].strftime('%d %b %H:%M') or 'not since it started'}, UTC)")
    who, copied = standby().one("select in_charge, copied_at from public.standby_switch")
    say(f"In charge: {dict(nuc='the NUC', standby='THE STANDBY', moving='changing over')[who]}")
    say(f"Last copy: {copied and copied.strftime('%d %b %H:%M UTC') or 'never'}")


# ---------------------------------------------------------------- handing back

def rows(content, cols):
    out = []
    for line in content.decode().splitlines():
        cells = []
        for v in line.split("\t"):
            cells.append(None if v == "\\N" else v.replace("\\\\", "\0").replace("\\t", "\t").replace("\\n", "\n").replace("\\r", "\r")
                         .replace("\\b", "\b").replace("\\f", "\f").replace("\\v", "\v").replace("\0", "\\"))
        out.append(dict(zip(cols, cells)))
    return out


def items(table, content, cols):
    """Each separate thing in a table (a shift, a job, an invoice, an expense) with a name a person knows it by."""
    out = {}
    for r in rows(content, cols):
        if table == "public.timesheet_sync":
            for e in json.loads(r["entries"] or "[]"):
                out["shift", e.get("id")] = (f"shift on {e.get('date')}, {e.get('start')} to {e.get('end')}", e)
            out["settings", "timesheet"] = ("timesheet settings", r.get("settings"))
        elif table == "public.jobs_sync":
            for kind, value in json.loads(r["data"] or "{}").items():
                if isinstance(value, list):
                    for i, x in enumerate(value):
                        x = x if isinstance(x, dict) else {"name": str(x)}
                        name = x.get("number") or " ".join(filter(None, [x.get("ref"), x.get("title")])) or x.get("name") or x.get("merchant") or x.get("desc") or x.get("date") or ""
                        out[kind, x.get("id", i)] = (f"{kind}: {name}", x)
                else:
                    out["settings", kind] = (f"jobs {kind}", value)
        else:
            out[table, r["id"]] = (f"{'expense' if 'expenses' in table else 'document'}: {r.get('name') or r.get('filename') or ''}", r)
    return out


def changes_since(before, now, cols):
    """What was added, changed or deleted on the NUC after its last copy went to the standby."""
    out = []
    for table in TABLES:
        a, b = items(table, before[table], cols[table]), items(table, now[table], cols[table])
        out += [f"added or changed: {b[k][0]}" for k in b if k not in a or a[k][1] != b[k][1]]
        out += [f"deleted: {a[k][0]}" for k in a if k not in b]
    return out


def hand_back():
    main, other = nuc(), standby()
    who = other.one("select in_charge from public.standby_switch")[0]
    if who == "nuc":
        raise BackupError("The NUC is already in charge, so there's nothing to hand back.")
    cols = check_shapes(main, other)
    say("1/4 Stopping changes on both sides...")
    set_nuc(main, "moving")
    other.cursor().execute("update public.standby_switch set in_charge = 'moving', changed_at = now()")
    try:
        say("2/4 Keeping a copy of both sides as they are now...")
        ours, theirs = read_tables(main, cols), read_tables(other, cols)
        our_files, their_files = main.files(), other.files()
        before, sent = last_copy()
        folder = HANDBACKS / f"{datetime.now(timezone.utc):%Y-%m-%d_%H%M%S_%f}"
        folder.mkdir(mode=0o700)
        for side, data in (("nuc", ours), ("standby", theirs)):
            for table, content in data.items():
                (folder / f"{side}.{table}.txt").write_bytes(content)
        (folder / "columns.json").write_text(json.dumps(cols, indent=1))
        late = changes_since(before, ours, cols) if before else ["(there's no record of the last copy, so this can't be checked)"]
        late += [f"file added: {n}" for n in our_files if n not in sent]
        (folder / "only on the NUC.txt").write_text("\n".join(late) + "\n")
        moved = changes_since(before or ours, theirs, cols)
        say(f"\n  Changes the standby will bring to the NUC: {len(moved)}")
        for line in moved[:20]:
            say("    " + line)
        if len(moved) > 20:
            say(f"    and {len(moved) - 20} more")
        say(f"\n  Saved on the NUC after its last copy, and NOT on the standby: {len(late)}")
        for line in late[:40]:
            say("    " + line)
        if late:
            say("  Write these down: they will need entering again. Both versions are kept on the NUC in\n  /var/backups/dk-handbacks/" + folder.name)
        if input("\nCarry on? Type yes: ").strip().lower() != "yes":
            raise BackupError("You chose not to. The standby stays in charge and nothing was changed.")

        say("3/4 Copying the standby to the NUC and comparing...")
        send_files(other, main, their_files, our_files)
        if not write_tables(main, theirs, cols, "moving"):
            raise BackupError("Something else changed who is in charge.")
        # Only files the standby deleted. One added on the NUC after the last copy is left where it is.
        remove_files(main, [n for n in our_files if n not in their_files and n in sent])
        if read_tables(main, cols) != theirs or not set(their_files) <= set(main.files()):
            raise BackupError("The NUC doesn't match the standby.")
        save_last(theirs, their_files)
    except BaseException:
        other.cursor().execute("update public.standby_switch set in_charge = 'standby' where in_charge = 'moving'")
        set_nuc(main, "standby")
        raise
    say("4/4 Putting the NUC in charge...")
    other.cursor().execute("update public.standby_switch set in_charge = 'nuc', copied_at = now(), changed_at = now()")
    set_nuc(main, "nuc")
    say("\nHANDED BACK. The NUC is in charge and accepts changes. The standby is view only again.")


if __name__ == "__main__":
    try:
        jobs = {"setup": setup, "run": run, "status": status, "hand-back": hand_back,
                "copy": lambda: say(copy_across(nuc(), standby()) or "Left alone: the standby is in charge.")}
        jobs[sys.argv[1]]()
    except (BackupError, psycopg2.Error, OSError) as e:
        say(f"\nPROBLEM: {str(e).strip()}")
        sys.exit(1)
    except KeyboardInterrupt:
        sys.exit(130)
