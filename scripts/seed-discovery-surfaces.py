"""Seed synthetic Discovery observations and KMS keys in local Platform API revision 0021."""
import argparse
from pathlib import Path
import sys
from uuid import NAMESPACE_URL, uuid5

import psycopg
from psycopg.types.json import Jsonb


FIXTURES = (
    {
        "key": "payments-saml", "surface": "IAM", "type": "crypto_setting",
        "name": "[UI Seed] Payments SAML federation", "algorithm": "RSA", "role": "signature", "bits": 2048,
        "attributes": {"integration": "Payments SAML federation", "provider": "Example identity provider",
                       "protocol": "SAML 2.0", "federation": "Workforce", "token_lifetime": "1 hour"},
    },
    {
        "key": "archive-kerberos", "surface": "IAM", "type": "crypto_setting",
        "name": "[UI Seed] Archive Kerberos configuration", "algorithm": "AES", "role": "encryption", "bits": 256,
        "attributes": {"integration": "Archive Kerberos", "provider": "Example directory", "protocol": "Kerberos",
                       "federation": "Internal realm", "token_lifetime": "8 hours"},
    },
    {
        "key": "gateway-openssl", "surface": "Infrastructure", "type": "library",
        "name": "[UI Seed] OpenSSL on gateway.example.test", "algorithm": "RSA", "role": "key_exchange", "bits": 2048,
        "attributes": {"host_id": "gateway.example.test", "kind": "Container", "os": "Example Linux",
                       "library": "OpenSSL", "version": "1.0.2", "supported": False, "protocols": ["TLS 1.2"],
                       "runtime_evidence": "Synthetic runtime library record"},
    },
    {
        "key": "archive-openssl", "surface": "Infrastructure", "type": "library",
        "name": "[UI Seed] OpenSSL on archive.example.test", "algorithm": "AES", "role": "encryption", "bits": 256,
        "attributes": {"host_id": "archive.example.test", "kind": "Server", "os": "Example Linux",
                       "library": "OpenSSL", "version": "3.5", "supported": True, "protocols": ["TLS 1.3"],
                       "runtime_evidence": "Synthetic installed library record"},
    },
    {
        "key": "archive-kms", "surface": "Cloud", "type": "kms_key",
        "name": "[UI Seed] Archive encryption key", "algorithm": "AES", "role": "encryption", "bits": 256,
        "attributes": {"application": "[UI Seed] Archive", "key_spec": "SYMMETRIC_DEFAULT",
                       "key_usage": "ENCRYPT_DECRYPT", "key_state": "Enabled", "region": "eu-west-1", "origin": "AWS_KMS"},
    },
    {
        "key": "payments-kms", "surface": "Cloud", "type": "kms_key",
        "name": "[UI Seed] Payments signing key", "algorithm": "RSA", "role": "signature", "bits": 2048,
        "attributes": {"application": "[UI Seed] Payments", "key_spec": "RSA_2048",
                       "key_usage": "SIGN_VERIFY", "key_state": "Enabled", "region": "eu-west-1", "origin": "AWS_KMS"},
    },
)

SURFACES = ("IAM", "Infrastructure", "Cloud")


def seed(conn, tenant_id, surfaces):
    conn.execute("SELECT pg_advisory_xact_lock(hashtext(%s)::bigint)", ("ui-discovery-seed:" + str(tenant_id),))
    for surface in surfaces:
        source_id = uuid5(NAMESPACE_URL, f"cipherctrl-ui-discovery-seed/{tenant_id}/{surface}")
        conn.execute("""
            INSERT INTO public.sources (tenant_id, id, name, connector_type, config, enabled)
            VALUES (%s, %s, %s, 'hostscan', '{}', false)
            ON CONFLICT (id) DO NOTHING
        """, (tenant_id, source_id, f"[UI Seed] {surface} observations"))
        for fixture in (item for item in FIXTURES if item["surface"] == surface):
            asset_id = uuid5(source_id, fixture["key"])
            attributes = {**fixture["attributes"], "ui_fixture": True}
            conn.execute("""
                INSERT INTO public.assets (tenant_id, id, canonical_key, type, name, environment, attributes)
                VALUES (%s, %s, %s, %s, %s, 'development', %s)
                ON CONFLICT (id) DO NOTHING
            """, (tenant_id, asset_id, "ui-discovery-seed:" + fixture["key"],
                  fixture["type"], fixture["name"], Jsonb(attributes)))
            conn.execute("""
                INSERT INTO public.asset_algorithms (
                    tenant_id, asset_id, source_id, algorithm_id, raw_name, role, key_size,
                    location, surface, method, use_state, confidence, evidence
                )
                SELECT %s, %s, %s, (SELECT id FROM public.algorithms WHERE name = %s), %s, %s, %s,
                       %s, %s, 'Synthetic fixture', 'Configured / present', 'High', %s
                WHERE NOT EXISTS (
                    SELECT 1 FROM public.asset_algorithms
                    WHERE tenant_id = %s AND asset_id = %s AND source_id = %s
                )
            """, (tenant_id, asset_id, source_id, fixture["algorithm"], fixture["algorithm"], fixture["role"],
                  fixture["bits"], "ui-discovery-seed/" + fixture["key"], surface, Jsonb(attributes),
                  tenant_id, asset_id, source_id))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--socket-dir", type=Path, required=True)
    parser.add_argument("--workspace", default="default")
    parser.add_argument("--surface", choices=SURFACES, action="append", help="Repeat to limit the seed to specific surfaces")
    parser.add_argument("--check", action="store_true", help="Execute fixture inserts and roll them back")
    args = parser.parse_args()
    if not (args.socket_dir / ".s.PGSQL.5432").is_socket():
        parser.error("--socket-dir must contain the local .s.PGSQL.5432 Unix socket")
    surfaces = args.surface or SURFACES
    try:
        with psycopg.connect(host=str(args.socket_dir.resolve()), port=5432, user="postgres",
                             dbname="postgres", connect_timeout=5) as conn:
            revision = conn.execute("SELECT version_num FROM public.alembic_version").fetchone()
            if revision != ("0021",):
                parser.error("this seed requires Platform API schema revision 0021")
            tenant = conn.execute(
                "SELECT id FROM public.tenants WHERE slug = %s AND status = 'active'", (args.workspace,)
            ).fetchone()
            if not tenant:
                parser.error("workspace is missing or inactive")
            if not conn.execute("SELECT 1 FROM public.connector_manifests WHERE type = 'hostscan'").fetchone():
                parser.error("wait for the local hostscan connector to register")
            conn.execute("SELECT set_config('app.tenant_id', %s, true)", (str(tenant[0]),))
            seed(conn, tenant[0], surfaces)
            counts = conn.execute("""
                SELECT surface, count(*) FROM public.asset_algorithms
                WHERE tenant_id = %s AND location LIKE 'ui-discovery-seed/%%' AND surface = ANY(%s)
                GROUP BY surface ORDER BY surface
            """, (tenant[0], list(surfaces))).fetchall()
            if args.check:
                conn.rollback()
        result = "Checked and rolled back" if args.check else "Committed"
        print(f"{result} in {args.workspace}: " + ", ".join(f"{surface}: {count}" for surface, count in counts))
    except psycopg.Error as error:
        print(f"Fixture load failed ({error.sqlstate or type(error).__name__}): {error.diag.message_primary}",
              file=sys.stderr)
        raise SystemExit(1) from None


if __name__ == "__main__":
    main()
