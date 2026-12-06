const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const assetReferencePattern = /^AST-[0-9]{4,12}$/i;

export function normalizeAssetId(value: string): string | undefined {
  if (uuidPattern.test(value)) return value.toLowerCase();
  if (assetReferencePattern.test(value)) return value.toUpperCase();
  return undefined;
}
