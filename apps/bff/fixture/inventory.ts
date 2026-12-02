import type { AssetListItem, AssetListPage, AssetListQuery } from '../src/asset-list';
import fixture from '../test/fixtures/inventory.json';
import type { PolicyInput, PolicyResource } from '../src/policy';
import { fixtureAnalyst } from './identity';

type ExtraAssets = ReturnType<typeof import('./expanded-data').expandedFixtureData>;

const assetIds = new Set(fixture.details.map(asset => asset.id));

export function permitsFixtureInventory({ subject, action, resource }: PolicyInput, extra?: ExtraAssets): Promise<boolean> {
  return Promise.resolve(
    subject.subjectID === fixtureAnalyst.subjectID &&
    subject.workspaceId === fixtureAnalyst.workspaceId &&
    resource.workspaceId === fixtureAnalyst.workspaceId &&
    (action === 'inventory:list' || (resource.assetId !== undefined && (assetIds.has(resource.assetId) || extra?.assetIds.has(resource.assetId) === true))),
  );
}

export function readFixtureInventory(resource: PolicyResource) {
  if (resource.assetId === undefined) return structuredClone(fixture.pages);
  return structuredClone(getFixtureAsset(resource.assetId));
}

const rows = fixture.pages.flatMap<AssetListItem & { canonical_key: string; algorithms: readonly string[] }>(({ response }) => response.items);

const previewRows = rows.map(row => ({
  ...row,
  quantum: row.algorithms.length ? 'vulnerable' as const : 'review' as const,
}));

export function fixtureInventoryOptions(extra: ExtraAssets) {
  const available = [...rows, ...extra.rows];
  return {
    type: [...new Set(available.map(row => row.type))].sort(),
    state: [...new Set(available.map(row => row.state))].sort(),
    application: [...new Set(available.map(row => row.application))].sort(),
  };
}

export async function listFixtureAssets(query: AssetListQuery, signal: AbortSignal, extra?: ExtraAssets): Promise<AssetListPage> {
  signal.throwIfAborted();
  const term = query.q?.toLowerCase();
  const matches = (extra ? [...previewRows, ...extra.rows] : rows).filter(row =>
    (!query.quantum || ('quantum' in row && row.quantum === query.quantum)) &&
    (!query.type || row.type === query.type) &&
    (!query.state || row.state === query.state) &&
    (!query.application || row.application === query.application) &&
    (!term || [row.id, row.name, row.canonical_key].some(value => value.toLowerCase().includes(term))),
  );
  return { total: matches.length, items: matches.slice(query.offset, query.offset + query.limit) };
}

export function getFixtureAsset(assetId: string, extra?: ExtraAssets) {
  return fixture.details.find(asset => asset.id === assetId) ?? extra?.detail.find(asset => asset.id === assetId);
}
