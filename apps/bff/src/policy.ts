export interface PolicySubject {
  readonly subjectID: string;
  readonly workspaceId: string;
  readonly role: string;
}

export interface PolicyResource {
  readonly workspaceId: string;
  readonly assetId?: string;
}

export interface PolicyInput {
  readonly subject: PolicySubject;
  readonly action: InventoryAction;
  readonly resource: PolicyResource;
}

export type InventoryAction = 'inventory:list' | 'inventory:read';
export type PolicyDecision = 'permit' | 'deny' | 'unauthenticated' | 'unavailable';
export type PolicyPort = (input: PolicyInput) => Promise<unknown>;

export async function authorizeInventory(
  evaluate: PolicyPort,
  subject: PolicySubject | undefined,
  action: string,
  resource: PolicyResource,
): Promise<PolicyDecision> {
  if (!subject?.subjectID.trim()) return 'unauthenticated';
  if (
    subject.role !== 'analyst' || !subject.workspaceId.trim() ||
    subject.workspaceId !== resource.workspaceId ||
    (action !== 'inventory:list' && action !== 'inventory:read') ||
    (action === 'inventory:read' ? !resource.assetId?.trim() : resource.assetId !== undefined)
  ) return 'deny';

  try {
    const decision = await evaluate({ subject, action, resource });
    if (decision === true) return 'permit';
    return decision === false ? 'deny' : 'unavailable';
  } catch {
    return 'unavailable';
  }
}
