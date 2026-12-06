"""Load synthetic UI fixtures into a local pgserver workspace."""
import argparse
from pathlib import Path
import sys

import psycopg
from psycopg import sql


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--socket-dir", type=Path, required=True, help="Local PostgreSQL Unix socket directory")
    parser.add_argument("--workspace", default="default", help="Existing development workspace slug")
    parser.add_argument("--check", action="store_true", help="Validate the inserts, then roll back the fixture rows")
    parser.add_argument("--history-only", action="store_true", help="Seed only the Overview chart snapshots")
    args = parser.parse_args()
    if not (args.socket_dir / ".s.PGSQL.5432").is_socket():
        parser.error(f"no PostgreSQL socket at {args.socket_dir / '.s.PGSQL.5432'}. Pass the directory containing the running server’s Unix socket")

    statements = Path(__file__).with_suffix(".sql").read_text(encoding="utf-8")
    try:
        with psycopg.connect(host=str(args.socket_dir.resolve()), port=5432, user="postgres", dbname="postgres",
                             connect_timeout=5) as conn:
            active = conn.execute(
                "SELECT id::text FROM public.tenants WHERE slug = %s AND status = 'active'", (args.workspace,)
            ).fetchone()
            if not active:
                parser.error("workspace is missing or inactive. Start the Platform API first")
            conn.execute(sql.SQL("SET LOCAL search_path TO {}, public").format(sql.Identifier(args.workspace)))
            conn.execute("SELECT set_config('app.tenant_id', %s, true)", (active[0],))
            conn.execute("SELECT pg_advisory_xact_lock(hashtext(%s)::bigint)", ("ui-seed:" + args.workspace,))
            history = Path(__file__).with_name("seed-overview-history.sql").read_text(encoding="utf-8")
            if args.history_only:
                result = conn.execute(history, prepare=False)
                inserted = result.rowcount
                refreshed = 0
                while result.nextset():
                    refreshed += result.rowcount
                if args.check:
                    conn.rollback()
                action = "Would insert / refresh" if args.check else "Inserted / refreshed"
                print(f"{action} {inserted} / {refreshed} daily snapshots in {args.workspace}.")
                return
            manifests = {row[0] for row in conn.execute("SELECT type FROM public.connector_manifests")}
            missing = {"github", "tls", "kms", "certs", "servicenow"} - manifests
            if missing:
                parser.error("start the local connectors and wait for registrations: " + ", ".join(sorted(missing)))
            conn.execute(statements, prepare=False)
            conn.execute(history, prepare=False)
            counts = conn.execute("""
                SELECT (SELECT count(*) FROM assets WHERE canonical_key LIKE 'ui-seed:%'),
                       (SELECT count(*) FROM sources WHERE name LIKE '[UI Seed]%'),
                       (SELECT count(*) FROM correlations WHERE key LIKE 'ui-seed:%')
            """).fetchone()
            if args.check:
                conn.rollback()
                print(f"Fixture check passed and rows rolled back in {args.workspace}.")
            else:
                print(f"Fixtures loaded into {args.workspace}.")
        print(f"Fixture rows checked: {counts[0]} assets, {counts[1]} sources, {counts[2]} correlation groups.")
    except psycopg.Error as error:
        print(f"Fixture load failed ({error.sqlstate or type(error).__name__}): {error.diag.message_primary or 'check the local database and migrations'}",
              file=sys.stderr)
        raise SystemExit(1) from None


if __name__ == "__main__":
    main()
