import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import overview from './fixtures/overview.json';
import runs from './fixtures/runs.json';
import { discoveryFixtureAssets } from '../fixture/discovery-assets';
import integrations from './fixtures/integrations.json';

const baselinePath = 'apps/bff/test/contracts/baseline.openapi.json';
const baselineHash = 'B082DBEFDF1FCE3EC7051CA71F2BAC65B7D83F12573DC960797AB17C6528DFEB';
const listPath = '/v1/assets';
const detailPath = '/v1/assets/{asset_id}';

type ResponseSchema = { $ref?: string; type?: string; items?: ResponseSchema };
type Baseline = {
  openapi: string;
  paths: Record<string, {
    get: { responses: { '200': { content: { 'application/json': { schema: ResponseSchema } } } } };
  }>;
  components: { schemas: Record<string, object> };
};
type AssetIdentity = { id: string; canonical_key: string; max_severity?: string | null };
type AssetPage = { total: number; items: AssetIdentity[] };
type InventoryFixtures = {
  pages: { offset: number; limit: number; response: AssetPage }[];
  details: AssetIdentity[];
};

const baselineBytes = readFileSync(baselinePath);
const baseline: Baseline = JSON.parse(baselineBytes.toString('utf8'));
const fixtures: InventoryFixtures = JSON.parse(
  readFileSync('apps/bff/test/fixtures/inventory.json', 'utf8'),
);

function asJsonSchemaRef(ref: string): string {
  return ref.replace(/^#\/components\/schemas\//, '#/$defs/');
}

const schemaId = 'https://schemas.cipherctrl.invalid/inventory-baseline';
const definitions = JSON.parse(JSON.stringify(baseline.components.schemas), (key, value: unknown) =>
  key === '$ref' && typeof value === 'string' ? asJsonSchemaRef(value) : value,
);

const ajv = new Ajv2020({ allErrors: true });
addFormats(ajv);
ajv.addSchema({ $id: schemaId, $defs: definitions });

function responseValidator(path: string) {
  const response = baseline.paths[path].get.responses['200'].content['application/json'].schema;
  const resolved = JSON.parse(JSON.stringify(response), (key, value: unknown) =>
    key === '$ref' && typeof value === 'string' ? schemaId + asJsonSchemaRef(value) : value);
  return ajv.compile(resolved);
}

const validateList = responseValidator(listPath);
const validateDetail = responseValidator(detailPath);
const overviewPath = '/v1/reports/overview';
const validateOverview = responseValidator(overviewPath);

test('Integrations fixtures conform to the original connector and source arrays', () => {
  for (const [path, items] of [
    ['/v1/connectors', integrations.connectors], ['/v1/sources', integrations.sources],
  ] as const) {
    const validate = responseValidator(path);
    assert.ok(validate(items), ajv.errorsText(validate.errors));
  }
});

test('Discovery demo assets conform to the unchanged baseline asset page', () => {
  assert.ok(validateList({ total: discoveryFixtureAssets.length, items: discoveryFixtureAssets }),
    ajv.errorsText(validateList.errors));
});

test('Discovery runs fixture matches the baseline array response', () => {
  const validateRuns = responseValidator('/v1/runs');
  assert.ok(validateRuns(runs), ajv.errorsText(validateRuns.errors));
  assert.ok(validateRuns([]), ajv.errorsText(validateRuns.errors));
  assert.equal(validateRuns([{ ...runs[0], started_at: 'invalid' }]), false);
});

test('Overview fixture conforms to the original response schema and preserves explicit zero buckets', () => {
  assert.equal(baseline.paths[overviewPath].get.responses['200'].content['application/json'].schema.$ref,
    '#/components/schemas/OverviewOut');
  assert.ok(validateOverview(overview), ajv.errorsText(validateOverview.errors));
  assert.equal(overview.findings_by_severity.critical, 0);
  assert.equal(validateOverview({ ...overview, findings_by_severity: { high: '1' } }), false);
});

test('validates against the exact approved OpenAPI 3.1 baseline snapshot', () => {
  assert.equal(baseline.openapi, '3.1.0');
  // The approved digest used CRLF. Normalize checkout line endings before hashing.
  const approvedBytes = baselineBytes.toString('utf8').replace(/\r?\n/g, '\r\n');
  assert.equal(createHash('sha256').update(approvedBytes).digest('hex').toUpperCase(), baselineHash);
  assert.equal(baseline.paths[listPath].get.responses['200'].content['application/json'].schema.$ref,
    '#/components/schemas/AssetPage');
  assert.equal(baseline.paths[detailPath].get.responses['200'].content['application/json'].schema.$ref,
    '#/components/schemas/AssetDetailOut');
});

test('list and detail fixture responses conform to their operation response schemas', () => {
  for (const { offset, response } of fixtures.pages) {
    assert.ok(validateList(response), `List offset ${offset}: ${ajv.errorsText(validateList.errors)}`);
  }

  for (const detail of fixtures.details) {
    assert.ok(validateDetail(detail), `Detail ${detail.id}: ${ajv.errorsText(validateDetail.errors)}`);
  }
});

test('fixtures include multiple pages, an empty page and nullable and omitted optional values', () => {
  const [first, second, empty] = fixtures.pages;
  assert.deepEqual(fixtures.pages.map(page => page.offset), [0, 2, 4]);
  assert.ok(fixtures.pages.every(page => page.limit === 2 && page.response.total === 3));
  assert.equal(first.response.items.length, 2);
  assert.equal(second.response.items.length, 1);
  assert.deepEqual(empty.response.items, []);
  assert.equal(first.response.items[1].max_severity, null);
  assert.ok(!Object.hasOwn(second.response.items[0], 'max_severity'));
});

test('every list UUID identifies exactly one matching detail fixture', () => {
  const rows = fixtures.pages.flatMap(({ response }) => response.items);
  const detailById = new Map(fixtures.details.map(detail => [detail.id, detail]));

  assert.equal(new Set(rows.map(row => row.id)).size, rows.length);
  assert.equal(detailById.size, fixtures.details.length);
  assert.equal(fixtures.details.length, rows.length);
  for (const row of rows) {
    assert.equal(detailById.get(row.id)?.canonical_key, row.canonical_key);
  }
});

test('rejects a malformed UUID, invalid timestamp and missing required response field', () => {
  const row = fixtures.pages[0].response.items[0];
  assert.equal(validateList({ total: 1, items: [{ ...row, id: 'not-a-uuid' }] }), false);
  assert.ok(validateList.errors?.some(error => error.keyword === 'format' && error.instancePath === '/items/0/id'));

  assert.equal(validateList({ items: [row] }), false);
  assert.ok(validateList.errors?.some(error => error.keyword === 'required' && error.params.missingProperty === 'total'));

  assert.equal(validateDetail({ ...fixtures.details[0], first_seen: 'not-a-timestamp' }), false);
  assert.ok(validateDetail.errors?.some(error => error.keyword === 'format' && error.instancePath === '/first_seen'));
});
