"""Safe Online SQLite Backup, SHA-256 Verification & Restore CLI for ATLAS (Phase 14).

Uses Python's built-in `sqlite3.Connection.backup()` API so backups are consistent
even while WAL mode is active under the running FastAPI server.

Usage:
  python backend/scripts/backup_restore.py backup [--dest backups]
  python backend/scripts/backup_restore.py restore --file backups/<backup.db> --target <restore.db>
  python backend/scripts/backup_restore.py verify --file backups/<backup.db>
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

DEFAULT_DB = Path(__file__).resolve().parents[1] / "data" / "atlas.db"


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def collect_table_counts(db_path: Path) -> dict[str, int]:
    con = sqlite3.connect(str(db_path))
    try:
        tables = [
            r[0] for r in con.execute(
                "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
            ).fetchall()
        ]
        return {t: con.execute(f"SELECT COUNT(1) FROM {t}").fetchone()[0] for t in tables}
    finally:
        con.close()


def cmd_backup(src_db: Path, dest_dir: Path) -> dict:
    if not src_db.exists():
        raise FileNotFoundError(f"Source DB not found: {src_db}")
    dest_dir.mkdir(parents=True, exist_ok=True)
    ts = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%SZ")
    out_db = dest_dir / f"atlas_backup_{ts}.db"
    manifest_path = dest_dir / f"atlas_backup_{ts}.manifest.json"

    src = sqlite3.connect(str(src_db), timeout=10.0)
    dst = sqlite3.connect(str(out_db))
    try:
        src.backup(dst)
        dst.execute("PRAGMA integrity_check;").fetchall()
    finally:
        dst.close()
        src.close()

    digest = sha256_file(out_db)
    counts = collect_table_counts(out_db)
    manifest = {
        "createdAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "sourceDb": str(src_db),
        "backupFile": str(out_db),
        "sizeBytes": out_db.stat().st_size,
        "sha256": digest,
        "tableCount": len(counts),
        "rowCounts": counts,
    }
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return manifest


def cmd_verify(backup_file: Path) -> dict:
    if not backup_file.exists():
        raise FileNotFoundError(f"Backup not found: {backup_file}")
    con = sqlite3.connect(str(backup_file))
    try:
        chk = con.execute("PRAGMA integrity_check;").fetchone()[0]
    finally:
        con.close()
    digest = sha256_file(backup_file)
    manifest_file = backup_file.with_name(backup_file.stem + ".manifest.json")
    manifest_match = None
    if manifest_file.exists():
        m = json.loads(manifest_file.read_text(encoding="utf-8"))
        manifest_match = m.get("sha256") == digest
    return {
        "file": str(backup_file),
        "sqliteIntegrity": chk,
        "sha256": digest,
        "manifestHashMatch": manifest_match,
        "tableCounts": collect_table_counts(backup_file),
    }


def cmd_restore(backup_file: Path, target_db: Path) -> dict:
    ver = cmd_verify(backup_file)
    if ver["sqliteIntegrity"] != "ok":
        raise RuntimeError(f"Backup failed SQLite integrity check: {ver['sqliteIntegrity']}")
    target_db.parent.mkdir(parents=True, exist_ok=True)
    src = sqlite3.connect(str(backup_file))
    dst = sqlite3.connect(str(target_db))
    try:
        src.backup(dst)
        chk = dst.execute("PRAGMA integrity_check;").fetchone()[0]
    finally:
        dst.close()
        src.close()
    return {
        "restoredTo": str(target_db),
        "sqliteIntegrity": chk,
        "sha256": sha256_file(target_db),
        "tableCounts": collect_table_counts(target_db),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="ATLAS SQLite Online Backup & Restore Tool")
    sub = parser.add_subparsers(dest="command", required=True)

    p_b = sub.add_parser("backup")
    p_b.add_argument("--source", default=os.getenv("ATLAS_DB_PATH") or str(DEFAULT_DB))
    p_b.add_argument("--dest", default="backups")

    p_v = sub.add_parser("verify")
    p_v.add_argument("--file", required=True)

    p_r = sub.add_parser("restore")
    p_r.add_argument("--file", required=True)
    p_r.add_argument("--target", required=True)

    args = parser.parse_args()
    if args.command == "backup":
        res = cmd_backup(Path(args.source), Path(args.dest))
    elif args.command == "verify":
        res = cmd_verify(Path(args.file))
    else:
        res = cmd_restore(Path(args.file), Path(args.target))
    print(json.dumps(res, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
