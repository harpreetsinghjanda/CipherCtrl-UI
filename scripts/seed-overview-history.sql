-- Fill 30 completed UTC days for the local UI. Refresh only rows that match the old seed.
WITH sample AS (
  SELECT (now() AT TIME ZONE 'UTC')::date - (31 - day) AS taken_on,
         105 + round(14 * sin(day / 4.0))::integer AS assessed,
         50 + round(17 * sin(day / 3.0) + 6 * cos(day / 5.0))::integer AS vulnerable,
         3 + day % 3 AS weak
  FROM generate_series(1, 30) AS days(day)
)
INSERT INTO readiness_snapshots (
 taken_on, application_id, assessed_assets, weak, vulnerable, review, hybrid, resistant,
 severity_critical, severity_high, severity_medium, severity_low, hndl_assets, readiness
)
SELECT taken_on, NULL, assessed, weak, vulnerable, 0, 0, assessed - vulnerable - weak,
       0, vulnerable, weak, assessed - vulnerable - weak, 0,
       round(100.0 * (assessed - vulnerable - weak) / assessed)::integer
FROM sample
ON CONFLICT DO NOTHING;

WITH previous_seed AS (
  SELECT (now() AT TIME ZONE 'UTC')::date - (31 - day) AS taken_on,
         80 + day / 2 AS old_assessed, 59 - day + day % 5 AS old_vulnerable,
         105 + round(14 * sin(day / 4.0))::integer AS assessed,
         50 + round(17 * sin(day / 3.0) + 6 * cos(day / 5.0))::integer AS vulnerable,
         3 + day % 3 AS weak
  FROM generate_series(1, 30) AS days(day)
)
UPDATE readiness_snapshots AS snapshot
SET assessed_assets = seed.assessed, vulnerable = seed.vulnerable,
    resistant = seed.assessed - seed.vulnerable - seed.weak,
    severity_high = seed.vulnerable,
    severity_low = seed.assessed - seed.vulnerable - seed.weak,
    readiness = round(100.0 * (seed.assessed - seed.vulnerable - seed.weak) / seed.assessed)::integer
FROM previous_seed AS seed
WHERE snapshot.taken_on = seed.taken_on AND snapshot.application_id IS NULL
  AND snapshot.tenant_id = current_setting('app.tenant_id')::uuid
  AND snapshot.assessed_assets = seed.old_assessed AND snapshot.vulnerable = seed.old_vulnerable
  AND snapshot.weak = seed.weak AND snapshot.review = 0 AND snapshot.hybrid = 0
  AND snapshot.resistant = seed.old_assessed - seed.old_vulnerable - seed.weak
  AND snapshot.severity_critical = 0 AND snapshot.severity_high = seed.old_vulnerable
  AND snapshot.severity_medium = seed.weak AND snapshot.severity_low = snapshot.resistant
  AND snapshot.hndl_assets = 0
  AND snapshot.readiness = round(100.0 * snapshot.resistant / seed.old_assessed)::integer;

-- Replace the most recent 12 generated fixture points with the chart sample.
WITH sample AS (
  SELECT vulnerable, readiness, ordinal::integer + 18 AS day
  FROM unnest(
    ARRAY[64, 71, 82, 94, 108, 117, 121, 119, 116, 112, 108, 105],
    ARRAY[8, 11, 16, 22, 25, 23, 18, 12, 9, 14, 19, 24]
  ) WITH ORDINALITY AS values_by_day(vulnerable, readiness, ordinal)
), counts AS (
  SELECT *, round(vulnerable * readiness / (100.0 - readiness))::integer AS resistant
  FROM sample
)
UPDATE readiness_snapshots AS snapshot
SET assessed_assets = seed.vulnerable + seed.resistant,
    weak = 0, vulnerable = seed.vulnerable, resistant = seed.resistant,
    severity_high = seed.vulnerable, severity_medium = 0, severity_low = seed.resistant,
    readiness = seed.readiness
FROM counts AS seed
WHERE snapshot.taken_on = (now() AT TIME ZONE 'UTC')::date - (31 - seed.day)
  AND snapshot.application_id IS NULL
  AND snapshot.tenant_id = current_setting('app.tenant_id')::uuid
  AND snapshot.assessed_assets = 105 + round(14 * sin(seed.day / 4.0))::integer
  AND snapshot.vulnerable = 50 + round(17 * sin(seed.day / 3.0) + 6 * cos(seed.day / 5.0))::integer
  AND snapshot.weak = 3 + seed.day % 3
  AND snapshot.review = 0 AND snapshot.hybrid = 0 AND snapshot.hndl_assets = 0
  AND snapshot.resistant = snapshot.assessed_assets - snapshot.vulnerable - snapshot.weak
  AND snapshot.severity_critical = 0 AND snapshot.severity_high = snapshot.vulnerable
  AND snapshot.severity_medium = snapshot.weak AND snapshot.severity_low = snapshot.resistant
  AND snapshot.readiness = round(100.0 * snapshot.resistant / NULLIF(snapshot.assessed_assets, 0))::integer;
