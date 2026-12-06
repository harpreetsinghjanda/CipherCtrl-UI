-- Run through seed-platform-ui.py against a migrated local development workspace.
-- Fixed UUIDs and fixture labels make reruns additive and recognizable.
INSERT INTO sources (id, name, connector_type, config, last_run_at)
VALUES
 ('a1500000-0000-4000-8000-000000000001', '[UI Seed] Code', 'github', '{"mode":"fixture"}', now() - interval '40 minutes'),
 ('a1500000-0000-4000-8000-000000000002', '[UI Seed] Network', 'tls', '{"mode":"fixture"}', now() - interval '300 minutes'),
 ('a1500000-0000-4000-8000-000000000003', '[UI Seed] Cloud', 'kms', '{"mode":"fixture"}', now() - interval '420 minutes'),
 ('a1500000-0000-4000-8000-000000000004', '[UI Seed] Certificates', 'certs', '{"mode":"fixture"}', now() - interval '1440 minutes'),
 ('a1500000-0000-4000-8000-000000000005', '[UI Seed] CMDB', 'servicenow', '{"mode":"fixture"}', now() - interval '30 minutes'),
 ('a1500000-0000-4000-8000-000000000006', '[UI Seed] Code never run', 'github', '{"mode":"fixture"}', NULL)
ON CONFLICT (id) DO NOTHING;

INSERT INTO applications (
 id, name, business_unit, criticality, data_sensitivity, confidentiality_years,
 internet_facing, business_owner, technical_owner, migration_complexity, source
)
VALUES
 ('a1500000-0000-4000-8000-000000000011', '[UI Seed] Payments', 'Finance', 'critical', 'restricted', 12, true, 'Fixture Finance', 'Fixture Engineering', 'high', 'manual'),
 ('a1500000-0000-4000-8000-000000000012', '[UI Seed] Archive', 'Operations', 'low', 'internal', 2, false, 'Fixture Operations', 'Fixture Engineering', 'low', 'manual'),
 ('a1500000-0000-4000-8000-000000000013', '[UI Seed] Unassessed', 'Operations', 'unknown', 'unknown', NULL, NULL, '', '', 'unknown', 'manual')
ON CONFLICT (id) DO NOTHING;

INSERT INTO assets (id, canonical_key, type, name, environment, data_class, attributes)
VALUES
 ('a1500000-0000-4000-8000-000000000021', 'ui-seed:repo:payments', 'repository', '[UI Seed] payments-api', 'development', 'restricted', '{"application":"[UI Seed] Payments"}'),
 ('a1500000-0000-4000-8000-000000000022', 'ui-seed:tls:payments', 'tls_endpoint', '[UI Seed] payments.example.test:443', 'development', 'restricted',
  '{"application":"[UI Seed] Payments","host":"payments.example.test","port":443,"ip_address":"192.0.2.10","protocol":"TLS","tls_version":"TLSv1.2","cipher_suite":"TLS_RSA_WITH_AES_128_CBC_SHA","key_exchange":"RSA","internet_facing":true}'),
 ('a1500000-0000-4000-8000-000000000023', 'ui-seed:kms:archive', 'kms_key', '[UI Seed] archive key', 'development', 'internal',
  '{"application":"[UI Seed] Archive","key_spec":"SYMMETRIC_DEFAULT","key_state":"Enabled","key_usage":"ENCRYPT_DECRYPT","region":"eu-west-1","origin":"AWS_KMS"}'),
 ('a1500000-0000-4000-8000-000000000024', 'ui-seed:repo:unassessed', 'repository', '[UI Seed] unassessed repository', 'development', 'unknown', '{"application":"[UI Seed] Unassessed"}')
ON CONFLICT (id) DO NOTHING;

INSERT INTO assets (id, canonical_key, type, name, environment, data_class, attributes)
SELECT seed.id::uuid, 'ui-seed:certificate:' || seed.suffix, 'certificate',
       '[UI Seed] ' || seed.label, 'development', 'internal',
       jsonb_build_object('application', '[UI Seed] Payments', 'issuer', 'UI Seed Test CA', 'signature_algorithm', 'sha256WithRSAEncryption',
                          'not_after', to_char((now() AT TIME ZONE 'UTC')::date + seed.days, 'YYYY-MM-DD') || 'T12:00:00Z')
FROM (VALUES
 ('a1500000-0000-4000-8000-000000000025', 'expired', 'expired.example.test', -4),
 ('a1500000-0000-4000-8000-000000000026', 'today', 'today.example.test', 0),
 ('a1500000-0000-4000-8000-000000000027', 'soon', 'payments.example.test', 15),
 ('a1500000-0000-4000-8000-000000000028', 'next', 'next.example.test', 45),
 ('a1500000-0000-4000-8000-000000000029', 'window', 'window.example.test', 60),
 ('a1500000-0000-4000-8000-00000000002a', 'boundary', 'boundary.example.test', 90),
 ('a1500000-0000-4000-8000-00000000002b', 'outside', 'outside.example.test', 91),
 ('a1500000-0000-4000-8000-00000000002c', 'unknown', 'unknown-expiry.example.test', NULL)
) AS seed(id, suffix, label, days)
ON CONFLICT (id) DO NOTHING;

INSERT INTO scan_runs (id, source_id, trigger, status, complete, record_count, error_count,
 assets_created, started_at, finished_at, scope, context_counts)
SELECT seed.id::uuid, seed.source_id::uuid, 'manual', seed.status, seed.status = 'completed',
       seed.records, seed.errors, seed.created, now() - seed.age, now() - seed.age + interval '4 minutes',
       seed.scope, seed.context_counts::jsonb
FROM (VALUES
 ('a1500000-0000-4000-8000-000000000031', 'a1500000-0000-4000-8000-000000000001', 'completed', 2, 0, 1, interval '2 hours', 'Repository: payments-api', '{}'),
 ('a1500000-0000-4000-8000-000000000032', 'a1500000-0000-4000-8000-000000000002', 'partial', 2, 1, 1, interval '5 hours', 'payments.example.test:443', '{}'),
 ('a1500000-0000-4000-8000-000000000033', 'a1500000-0000-4000-8000-000000000003', 'failed', 0, 1, 0, interval '7 hours', 'Region: eu-west-1', '{}'),
 ('a1500000-0000-4000-8000-000000000034', 'a1500000-0000-4000-8000-000000000004', 'completed', 0, 0, 0, interval '1 day', 'Certificate inventory', '{}'),
 ('a1500000-0000-4000-8000-000000000035', 'a1500000-0000-4000-8000-000000000005', 'completed', 0, 0, 0, interval '30 minutes', 'CMDB applications', '{"applications":2,"servers":1}'),
 ('a1500000-0000-4000-8000-000000000036', 'a1500000-0000-4000-8000-000000000001', 'failed', 0, 1, 0, interval '40 minutes', 'Repository: payments-api', '{}')
) AS seed(id, source_id, status, records, errors, created, age, scope, context_counts)
ON CONFLICT (id) DO NOTHING;

INSERT INTO raw_observations (record_id, run_id, source_id, type, payload, payload_hash, status, asset_id)
VALUES
 ('a1500000-0000-4000-8000-000000000041', 'a1500000-0000-4000-8000-000000000031', 'a1500000-0000-4000-8000-000000000001',
  'ui_seed', '{"fixture":"ui-seed"}', md5('ui-seed:code'), 'processed', 'a1500000-0000-4000-8000-000000000021'),
 ('a1500000-0000-4000-8000-000000000042', 'a1500000-0000-4000-8000-000000000032', 'a1500000-0000-4000-8000-000000000002',
  'ui_seed', '{"fixture":"ui-seed"}', md5('ui-seed:tls'), 'processed', 'a1500000-0000-4000-8000-000000000022'),
 ('a1500000-0000-4000-8000-000000000043', 'a1500000-0000-4000-8000-000000000032', 'a1500000-0000-4000-8000-000000000002',
  'ui_seed', '{"fixture":"ui-seed"}', md5('ui-seed:tls-error'), 'error', NULL),
 ('a1500000-0000-4000-8000-000000000044', 'a1500000-0000-4000-8000-000000000031', 'a1500000-0000-4000-8000-000000000001',
  'ui_seed', '{"fixture":"ui-seed"}', md5('ui-seed:code-second'), 'processed', 'a1500000-0000-4000-8000-000000000021')
ON CONFLICT (record_id) DO NOTHING;

WITH uses AS (
 SELECT * FROM (VALUES
  ('a1500000-0000-4000-8000-000000000021', 'a1500000-0000-4000-8000-000000000001', 'a1500000-0000-4000-8000-000000000031', 'RSA', 'signature', 2048, 'src/signing.py:42', 'Code', 'Medium'),
  ('a1500000-0000-4000-8000-000000000021', 'a1500000-0000-4000-8000-000000000001', 'a1500000-0000-4000-8000-000000000031', 'AES', 'encryption', 256, 'src/storage.py:18', 'Code', 'High'),
  ('a1500000-0000-4000-8000-000000000022', 'a1500000-0000-4000-8000-000000000002', 'a1500000-0000-4000-8000-000000000032', 'RSA', 'key_exchange', 2048, 'payments.example.test:443', 'Network traffic', 'High'),
  ('a1500000-0000-4000-8000-000000000023', 'a1500000-0000-4000-8000-000000000003', 'a1500000-0000-4000-8000-000000000033', 'AES', 'encryption', 256, 'archive key', 'Cloud', 'High')
 ) AS x(asset_id, source_id, run_id, algorithm, role, bits, location, surface, confidence)
 UNION ALL
 SELECT id::text, 'a1500000-0000-4000-8000-000000000004', 'a1500000-0000-4000-8000-000000000034',
        'RSA', 'signature', 2048, name, 'Cloud', 'High'
 FROM assets WHERE canonical_key LIKE 'ui-seed:certificate:%'
)
INSERT INTO asset_algorithms (asset_id, source_id, run_id, algorithm_id, raw_name, role, key_size, location, surface, confidence)
SELECT u.asset_id::uuid, u.source_id::uuid, u.run_id::uuid, a.id, u.algorithm, u.role, u.bits, u.location, u.surface, u.confidence
FROM uses u LEFT JOIN public.algorithms a ON a.name = u.algorithm
WHERE NOT EXISTS (
 SELECT 1 FROM asset_algorithms old
 WHERE old.asset_id = u.asset_id::uuid AND old.source_id = u.source_id::uuid AND old.role = u.role AND old.location = u.location
);

INSERT INTO asset_links (id, from_asset, to_asset, kind, basis, source_id)
VALUES ('a1500000-0000-4000-8000-000000000051', 'a1500000-0000-4000-8000-000000000022',
 'a1500000-0000-4000-8000-000000000027', 'presents', 'fingerprint_match', 'a1500000-0000-4000-8000-000000000002')
ON CONFLICT (id) DO NOTHING;

INSERT INTO policies (id, name, version, enabled)
VALUES ('a1500000-0000-4000-8000-000000000061', '[UI Seed] Synthetic policy', 1, false)
ON CONFLICT (id) DO NOTHING;

INSERT INTO findings (id, asset_id, policy_id, role, algorithm_name, key_size, severity, state, message, workflow, owner, due_date, resolved_at, exception_kind)
VALUES
 ('a1500000-0000-4000-8000-000000000062', 'a1500000-0000-4000-8000-000000000022', 'a1500000-0000-4000-8000-000000000061', 'key_exchange', 'RSA', 2048, 'critical', 'open', '[UI Seed] Static RSA key exchange', 'assigned', 'Fixture Engineering', current_date - 2, NULL, NULL),
 ('a1500000-0000-4000-8000-000000000063', 'a1500000-0000-4000-8000-000000000025', 'a1500000-0000-4000-8000-000000000061', 'signature', 'RSA', 2048, 'high', 'open', '[UI Seed] Expired certificate', 'new', NULL, current_date + 5, NULL, NULL),
 ('a1500000-0000-4000-8000-000000000064', 'a1500000-0000-4000-8000-000000000021', 'a1500000-0000-4000-8000-000000000061', 'signature', 'RSA', 2048, 'medium', 'resolved', '[UI Seed] Retired signing use', 'new', NULL, NULL, now() - interval '1 day', NULL),
 ('a1500000-0000-4000-8000-000000000065', 'a1500000-0000-4000-8000-000000000027', 'a1500000-0000-4000-8000-000000000061', 'signature', 'RSA', 2048, 'low', 'excepted', '[UI Seed] Accepted compatibility risk', 'new', NULL, NULL, NULL, 'accepted_risk'),
 ('a1500000-0000-4000-8000-000000000066', 'a1500000-0000-4000-8000-000000000028', 'a1500000-0000-4000-8000-000000000061', 'signature', 'RSA', 2048, 'low', 'excepted', '[UI Seed] False positive example', 'new', NULL, NULL, NULL, 'false_positive')
ON CONFLICT (id) DO NOTHING;

INSERT INTO finding_tickets (id, finding_id, system, ticket_key, url, created_by)
VALUES ('a1500000-0000-4000-8000-000000000067', 'a1500000-0000-4000-8000-000000000062', 'jira', 'UISEED-1', 'https://tickets.example.test/UISEED-1', 'ui-seed')
ON CONFLICT (id) DO NOTHING;

INSERT INTO finding_validations (finding_id, actor, source, note)
SELECT 'a1500000-0000-4000-8000-000000000062', 'ui-seed', 'person', 'Synthetic test evidence'
WHERE NOT EXISTS (
 SELECT 1 FROM finding_validations WHERE finding_id = 'a1500000-0000-4000-8000-000000000062' AND actor = 'ui-seed'
);

INSERT INTO correlations (id, key, kind, match_type, confidence, status, title, application, from_asset, to_asset, records, evidence, conflicts)
VALUES (
 'a1500000-0000-4000-8000-000000000071', 'ui-seed:correlation:payments', 'fingerprint', 'weak', 60, 'needs_review',
 '[UI Seed] Payments endpoint and certificate', '[UI Seed] Payments',
 'a1500000-0000-4000-8000-000000000022', 'a1500000-0000-4000-8000-000000000027',
 '[{"source":"tls","label":"Payments endpoint","asset_id":"a1500000-0000-4000-8000-000000000022"},{"source":"certs","label":"Payments certificate","asset_id":"a1500000-0000-4000-8000-000000000027"}]',
 '[{"type":"hostname","value":"payments.example.test","matched":true,"detail":"Synthetic evidence"}]',
 '["Synthetic fingerprint conflict"]'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO readiness_snapshots (
 taken_on, application_id, assessed_assets, weak, vulnerable, review, hybrid, resistant,
 severity_critical, severity_high, severity_medium, severity_low, hndl_assets, readiness
)
SELECT day::date, NULL, assessed, 0, vulnerable, 0, 0, assessed - vulnerable, 0, vulnerable, 0, assessed - vulnerable, 0, readiness
FROM (VALUES
 (date_trunc('month', now() AT TIME ZONE 'UTC') - interval '3 months', 10, 8, 20),
 (date_trunc('month', now() AT TIME ZONE 'UTC') - interval '2 months', 10, 6, 40),
 (date_trunc('month', now() AT TIME ZONE 'UTC') - interval '1 month', 0, 0, NULL)
) AS seed(day, assessed, vulnerable, readiness)
ON CONFLICT DO NOTHING;

-- Additional inventory and graph coverage. These extend the existing seed on rerun.
INSERT INTO assets (id, canonical_key, type, name, environment, data_class, attributes)
VALUES
 ('a1500000-0000-4000-8000-000000000081', 'ui-seed:key-pair:payments', 'key_pair', '[UI Seed] Payments public key',
  'development', 'restricted', '{"application":"[UI Seed] Payments"}'),
 ('a1500000-0000-4000-8000-000000000082', 'ui-seed:hsm:archive', 'hsm_cluster', '[UI Seed] Archive HSM',
  'development', 'internal', '{"application":"[UI Seed] Archive"}')
ON CONFLICT (id) DO NOTHING;

INSERT INTO asset_algorithms (asset_id, source_id, run_id, algorithm_id, raw_name, role, key_size, location, surface, method, use_state)
SELECT a.id, 'a1500000-0000-4000-8000-000000000004', 'a1500000-0000-4000-8000-000000000034',
       al.id, 'RSA', 'signature', 2048, 'Payments public key', 'Cloud', 'Certificate inventory', 'Configured / present'
FROM assets a LEFT JOIN public.algorithms al ON al.name = 'RSA'
WHERE a.id = 'a1500000-0000-4000-8000-000000000081'
AND NOT EXISTS (
 SELECT 1 FROM asset_algorithms use_row WHERE use_row.asset_id = a.id AND use_row.location = 'Payments public key'
);

INSERT INTO asset_links (id, from_asset, to_asset, kind, basis, source_id)
VALUES
 ('a1500000-0000-4000-8000-000000000083', 'a1500000-0000-4000-8000-000000000027', 'a1500000-0000-4000-8000-000000000081',
  'uses_key_pair', 'fingerprint_match', 'a1500000-0000-4000-8000-000000000004'),
 ('a1500000-0000-4000-8000-000000000084', 'a1500000-0000-4000-8000-000000000021', 'a1500000-0000-4000-8000-000000000023',
  'references', 'string_reference', 'a1500000-0000-4000-8000-000000000001')
ON CONFLICT (id) DO NOTHING;

INSERT INTO itsm_hosts (id, instance, sys_id, source_id, name, fqdn, ip_addresses, os, environment, application, owner_name)
VALUES (
 'a1500000-0000-4000-8000-000000000085', 'ui-seed.example.test', 'ui-seed-payments-host',
 'a1500000-0000-4000-8000-000000000005', '[UI Seed] Payments host', 'payments.example.test',
 '["192.0.2.10"]', 'Example Linux', 'development', '[UI Seed] Payments', 'Fixture Engineering'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO finding_events (finding_id, actor, from_status, to_status, owner, note)
SELECT 'a1500000-0000-4000-8000-000000000062', 'ui-seed', 'new', 'assigned', 'Fixture Engineering',
       'Synthetic triage history'
WHERE NOT EXISTS (
 SELECT 1 FROM finding_events WHERE finding_id = 'a1500000-0000-4000-8000-000000000062' AND actor = 'ui-seed'
);

INSERT INTO teams (id, name, lead, description)
VALUES
 ('a1500000-0000-4000-8000-000000000091', '[UI Seed] Crypto Engineering', 'Fixture Lead', 'Synthetic application owners'),
 ('a1500000-0000-4000-8000-000000000092', '[UI Seed] Audit Review', '', 'Synthetic readers')
ON CONFLICT (id) DO NOTHING;

-- Disabled local directory rows for admin rendering. They have no usable password.
INSERT INTO users (id, username, password_hash, display_name, role, active, email, team_id)
VALUES
 ('a1500000-0000-4000-8000-000000000093', 'ui-seed-analyst', '!', '[UI Seed] Analyst', 'analyst', false,
  'analyst@example.test', 'a1500000-0000-4000-8000-000000000091'),
 ('a1500000-0000-4000-8000-000000000094', 'ui-seed-reader', '!', '[UI Seed] Reader', 'reader', false,
  NULL, 'a1500000-0000-4000-8000-000000000092')
ON CONFLICT (id) DO NOTHING;

INSERT INTO notifications (kind, severity, title, body, entity_type, entity_id, dedupe_key, at)
VALUES
 ('finding.new', 'critical', '[UI Seed] New critical finding', 'Synthetic static RSA finding for the payments endpoint.',
  'asset', 'a1500000-0000-4000-8000-000000000022', 'ui-seed:finding', now() - interval '20 minutes'),
 ('run.failed', 'high', '[UI Seed] Code run failed', 'Synthetic failure for source status and notification rendering.',
  'scan_run', 'a1500000-0000-4000-8000-000000000036', 'ui-seed:run', now() - interval '35 minutes'),
 ('certificate.expiring', 'medium', '[UI Seed] Certificate expires soon', 'Synthetic certificate expiry notification.',
  'asset', 'a1500000-0000-4000-8000-000000000027', 'ui-seed:certificate', now() - interval '1 hour')
ON CONFLICT (dedupe_key) DO NOTHING;
