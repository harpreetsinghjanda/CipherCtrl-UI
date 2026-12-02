export const hostedDomains = ['auth', 'overview', 'discovery', 'inventory', 'analysis', 'integrations', 'all'] as const;
export type HostedDomain = typeof hostedDomains[number];

export function isHostedDomain(value: string | undefined): value is HostedDomain {
  return hostedDomains.includes(value as HostedDomain);
}
