import type { AssetListPage, AssetListQuery } from '../src/asset-list';
import inventory from '../test/fixtures/inventory.json';

// Demo aliases from the handoff, pending backend agreement.
export const discoveryFixtureTypes = {
  code: 'code',
  network: 'network',
  iam: 'iam',
  'cloud-kms': 'cloud_kms',
  infrastructure: 'infrastructure',
} as const;

const base = inventory.pages[0].response.items[0];
const examples = [
  ['code', 'payments-api repository'],
  ['code', 'identity-service repository'],
  ['code', 'gateway repository'],
  ['network', 'Branch TLS listener'],
  ['iam', 'Identity signing integration'],
  ['cloud_kms', 'Cloud signing key'],
  ['infrastructure', 'Workload crypto library'],
] as const;

export const discoveryFixtureAssets = examples.map(([type, name], index) => ({
  ...base,
  id: '5f3407c0-4f24-4b14-a1bc-00000000000' + (index + 1),
  canonical_key: 'fixture-discovery:' + (index + 1),
  type,
  name,
  application: 'Fixture discovery',
}));

export async function listDiscoveryFixtureAssets(query: AssetListQuery, signal: AbortSignal, rows: readonly AssetListPage['items'][number][] = discoveryFixtureAssets): Promise<AssetListPage> {
  signal.throwIfAborted();
  const term = query.q?.toLowerCase();
  const matches = rows.filter(row => row.type === query.type && (!term ||
    [row.name, row.discovery?.Location, ...(row.algorithms ?? [])].some(value => value?.toLowerCase().includes(term))));
  return { total: matches.length, items: matches.slice(query.offset, query.offset + query.limit) };
}
