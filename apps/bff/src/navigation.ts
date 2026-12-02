import type { PolicyDecision } from './policy';

export const sectionFlags = [
  'nav.overview',
  'nav.discovery',
  'nav.cryptobom',
  'nav.graph',
  'nav.risk',
  'nav.migration',
  'nav.remediation',
  'nav.reports',
  'nav.integrations',
  'nav.users-access',
  'nav.settings',
  'nav.help',
] as const;

export type SectionFlag = typeof sectionFlags[number];
export type SectionDecisions = Record<SectionFlag, boolean>;

export function sectionDecisions(evaluate: (flag: SectionFlag) => boolean): SectionDecisions {
  return Object.fromEntries(sectionFlags.map(flag => [flag, evaluate(flag)])) as SectionDecisions;
}

export function loadFeatureFlags(env: NodeJS.ProcessEnv): SectionDecisions {
  return sectionDecisions(flag => env['BFF_FLAG_' + flag.replace(/[.-]/g, '_').toUpperCase()] === 'true');
}

export function isNavigationEnabled(
  flags: Readonly<Partial<Record<string, boolean>>>,
  section: SectionFlag,
  childFlag?: string,
): boolean {
  return sectionFlags.includes(section) &&
    Object.hasOwn(flags, section) && flags[section] === true &&
    (childFlag === undefined || (Object.hasOwn(flags, childFlag) && flags[childFlag] === true));
}


export async function authorizeSection(
  evaluate: () => Promise<PolicyDecision>,
  flags: Readonly<Partial<Record<string, boolean>>>,
  section: SectionFlag,
  childFlag?: string,
): Promise<PolicyDecision> {
  const decision = await evaluate();
  if (decision !== 'permit') return decision;
  return isNavigationEnabled(flags, section, childFlag) ? 'permit' : 'deny';
}
