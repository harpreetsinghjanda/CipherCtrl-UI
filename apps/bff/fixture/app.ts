import { AsyncLocalStorage } from 'node:async_hooks';
import { registerAssetDetail } from '../src/asset-detail';
import { registerAssetFilterOptions } from '../src/asset-options';
import { registerAssetList } from '../src/asset-list';
import { buildBff } from '../src/app';
import { registerCbomReport } from '../src/cbom-report';
import { registerCertificateReport } from '../src/certificate-report';
import { registerReportExports } from '../src/report-exports';
import { loadBffConfig } from '../src/config';
import { registerDiscoveryRuns } from '../src/discovery-runs';
import { registerDiscoveryOverview } from '../src/discovery-overview';
import { registerDiscoveryCorrelations, type CorrelationQuery } from '../src/discovery-correlations';
import { sendPublicError } from '../src/errors';
import { authorizeSection, loadFeatureFlags, sectionDecisions, sectionFlags, type SectionFlag } from '../src/navigation';
import type { PlatformReadModels } from '../src/platform-read-models';
import { registerOverview } from '../src/overview';
import { authorizeInventory, type PolicyPort, type PolicyDecision, type PolicyResource, type PolicySubject } from '../src/policy';
import { fixtureInventoryOptions, getFixtureAsset, listFixtureAssets, permitsFixtureInventory, readFixtureInventory } from './inventory';
import { expandedFixtureData } from './expanded-data';
import inventory from '../test/fixtures/inventory.json';
import { registerFixtureSessions } from './session';
import { fixtureAnalyst } from './identity';
import { registerCryptoGraph } from './crypto-graph';
import { registerAssetRisk } from './asset-risk';
import { registerIntegrations } from './integrations';
import { discoveryFixtureTypes, listDiscoveryFixtureAssets } from './discovery-assets';
import overviewFixture from '../test/fixtures/overview.json';
import runFixtures from '../test/fixtures/runs.json';
import cbomFixture from '../test/fixtures/cbom.json';
import certificateReport from '../test/fixtures/certificate-report.json';
import integrationFixture from '../test/fixtures/integrations.json';
import type { HostedDomain } from './hosted-domain';

const inventorySection = 'nav.cryptobom';
const overviewSection = 'nav.overview';
const discoverySection = 'nav.discovery';
const reportsSection = 'nav.reports';
const graphSection = 'nav.graph';
const riskSection = 'nav.risk';
const integrationsSection = 'nav.integrations';

async function fixtureWorkspacePolicy(subject: PolicySubject): Promise<PolicyDecision> {
  return subject.subjectID === fixtureAnalyst.subjectID && subject.role === fixtureAnalyst.role &&
    subject.workspaceId === fixtureAnalyst.workspaceId ? 'permit' : 'deny';
}

async function overviewPolicy(subject: PolicySubject): Promise<PolicyDecision> {
  return subject.subjectID === fixtureAnalyst.subjectID && subject.role === fixtureAnalyst.role &&
    subject.workspaceId === overviewFixture.workspace ? 'permit' : 'deny';
}

const navigationPolicy: Partial<Record<SectionFlag, (subject: PolicySubject) => Promise<PolicyDecision>>> = {
  [inventorySection]: subject => authorizeInventory(permitsFixtureInventory, subject, 'inventory:list', {
    workspaceId: subject.workspaceId,
  }),
  [overviewSection]: overviewPolicy,
  [discoverySection]: fixtureWorkspacePolicy,
  [reportsSection]: fixtureWorkspacePolicy,
  [graphSection]: fixtureWorkspacePolicy,
  [riskSection]: fixtureWorkspacePolicy,
  [integrationsSection]: fixtureWorkspacePolicy,
};

export function buildFixtureBff(env: NodeJS.ProcessEnv, now = Date.now, pilot?: {
  app: ReturnType<typeof buildBff>;
  permitsFixture(cookie: string | undefined): Promise<boolean>;
  live?: PlatformReadModels;
  expectedHost?: string;
  domain?: HostedDomain;
}) {
  if (!pilot && (env.BFF_FIXTURE_SESSION !== '1' || (env.NODE_ENV !== 'development' && env.NODE_ENV !== 'test'))) {
    throw new Error('BFF_FIXTURE_SESSION requires an explicit development or test environment.');
  }

  if (env.BFF_UPSTREAM_ORIGIN !== undefined || env.BFF_POLICY_MODE !== undefined || env.BFF_INVENTORY_MODE !== undefined) {
    throw new Error('BFF_FIXTURE_SESSION selects the entire local bundle and cannot be combined with adapter or upstream overrides.');
  }
  if (env.BFF_PLATFORM_API_MODE === 'live' && !pilot?.live) {
    throw new Error('Live platform API mode requires the authenticated Cognito local pilot; fixture-only sessions cannot call the API.');
  }

  const live = pilot?.live;
  const config = loadBffConfig(env);
  const origin = fixtureOrigin(env.BFF_FIXTURE_ORIGIN ?? `http://127.0.0.1:${config.port}`);
  const app = pilot?.app ?? buildBff(config);
  const flags = loadFeatureFlags(env);
  const profile = env.BFF_FIXTURE_DATA ?? (env.NODE_ENV === 'development' ? 'expanded' : 'compact');
  if (profile !== 'expanded' && profile !== 'compact') throw new Error('Invalid BFF_FIXTURE_DATA profile.');
  const extra = profile === 'expanded' ? expandedFixtureData(now()) : undefined;
  const details = extra ? [...inventory.details, ...extra.detail] : inventory.details;
  const orderedRuns = [...(extra?.runs ?? runFixtures)].sort((left, right) =>
    Date.parse(right.started_at) - Date.parse(left.started_at) || left.id.localeCompare(right.id));
  const inventoryPolicy: PolicyPort = async input => {
    // The live API scopes asset access to the configured workspace.
    if (live) return await fixtureWorkspacePolicy(input.subject) === 'permit';
    return permitsFixtureInventory(input, extra);
  };
  const includes = (...domains: Exclude<HostedDomain, 'all'>[]) =>
    !pilot?.domain || pilot.domain === 'all' || domains.includes(pilot.domain as Exclude<HostedDomain, 'all'>);
  let subjectFromSession: ((cookie: string | undefined) => Promise<PolicySubject | undefined>) | undefined;
  function inventoryDecision(cookie: string | undefined, action: string, resource: PolicyResource) {
    return authorizeSection(
      async () => authorizeInventory(inventoryPolicy, await subjectFromSession?.(cookie), action, resource),
      flags,
      inventorySection,
    );
  }

  app.register(async scope => {
    const fixtureSession = pilot ? undefined : registerFixtureSessions(scope, origin, now);
    const pilotRequest = new AsyncLocalStorage<{ permit?: Promise<boolean> }>();
    if (pilot) scope.addHook('onRequest', (request, reply, done) => {
      if (request.headers.host !== (pilot.expectedHost ?? 'localhost:4200') || request.headers['sec-fetch-site'] === 'cross-site') {
        sendPublicError(reply, request.id, 403);
        return;
      }
      pilotRequest.run({}, done);
    });
    const resolveSubject = async (cookie: string | undefined) => {
      if (!pilot) return fixtureSession?.(cookie);
      const current = pilotRequest.getStore();
      const permitted = current ? (current.permit ??= pilot.permitsFixture(cookie)) : pilot.permitsFixture(cookie);
      return await permitted ? fixtureAnalyst : undefined;
    };
    subjectFromSession = resolveSubject;
    if (includes('integrations')) {
      registerIntegrations(scope, cookie => authorizeSection(async () => {
        const subject = await resolveSubject(cookie);
        return subject ? fixtureWorkspacePolicy(subject) : 'unauthenticated';
      }, flags, integrationsSection), extra?.integrations,
      live ? (_cookie, signal) => live.integrations(signal) : undefined);
    }
    const authorizeAssetSection = (section: SectionFlag) => async (cookie: string | undefined, assetId?: string) => {
      const subject = await resolveSubject(cookie);
      return authorizeSection(() => authorizeInventory(
        inventoryPolicy, subject, assetId ? 'inventory:read' : 'inventory:list',
        { workspaceId: subject?.workspaceId ?? '', assetId },
      ), flags, section);
    };
    if (includes('analysis')) {
      registerCryptoGraph(scope, authorizeAssetSection(graphSection), env.BFF_FIXTURE_GRAPH === '1', details,
        live ? (_cookie, signal) => live.graph(signal) : undefined);
      registerAssetRisk(scope, authorizeAssetSection(riskSection), env.BFF_FIXTURE_RISK === '1', details, extra?.scores, live,
        extra?.applicationRisks ?? []);
    }
    const authorizeDiscovery = (cookie: string | undefined) => authorizeSection(async () => {
      const subject = await resolveSubject(cookie);
      return subject ? fixtureWorkspacePolicy(subject) : 'unauthenticated';
    }, flags, discoverySection);
    if (includes('discovery')) {
      const emptyCorrelations = { total: 0, counts: { needs_review: 0, auto_matched: 0, confirmed: 0, rejected: 0 }, items: [] };
      registerDiscoveryOverview(scope, {
        authorize: authorizeDiscovery,
        read: live ? (_cookie, signal) => live.discoveryOverview(signal) : async () => ({
          overview: extra?.overview ?? overviewFixture,
          connectors: extra?.integrations.connectors ?? integrationFixture.connectors,
          sources: extra?.integrations.sources ?? integrationFixture.sources,
          runs: (extra?.runs ?? runFixtures).slice(0, 50),
          correlations: extra?.correlations ?? emptyCorrelations,
        }),
        demo: !live,
      });
      registerDiscoveryCorrelations(scope, {
        authorize: authorizeDiscovery,
        read: live ? (_cookie, query, signal) => live.correlations(query, signal)
          : (_cookie, query: CorrelationQuery) => {
            const source = extra?.correlations ?? emptyCorrelations;
            const matches = source.items.filter(item => (!query.status || query.status === item.status) &&
              (!query.match_type || query.match_type === item.match_type) && (!query.kind || query.kind === item.kind) &&
              (!query.q || item.title.toLowerCase().includes(query.q.toLowerCase())));
            return { total: matches.length, counts: source.counts, items: matches.slice(query.offset, query.offset + query.limit) };
          },
        demo: !live,
      });
      registerDiscoveryRuns(scope, {
        authorize: authorizeDiscovery,
        read: (_cookie, offset, limit, signal, q) => {
          if (live) return live.runs(offset, limit, signal, q);
          const matches = q ? orderedRuns.filter(run => run.source_name.toLowerCase().includes(q.toLowerCase())) : orderedRuns;
          return matches.slice(offset, offset + limit);
        },
      });
    }
    const authorizeReports = (cookie: string | undefined) => authorizeSection(async () => {
      const subject = await resolveSubject(cookie);
      return subject ? fixtureWorkspacePolicy(subject) : 'unauthenticated';
    }, flags, reportsSection);
    if (includes('inventory')) {
      registerCbomReport(scope, { authorize: authorizeReports, read: live?.cbom ?? (() => extra?.cbom ?? cbomFixture) });
      const readCertificates = live?.certificates ?? (() => extra?.certificates ?? certificateReport);
      registerCertificateReport(scope, authorizeReports, readCertificates);
      registerCertificateReport(scope, authorizeReports, readCertificates, true);
      registerReportExports(scope, {
        authorize: authorizeReports,
        demo: !live,
        executiveRead: live?.executiveReadiness ?? (async () => ({
          overview: extra?.overview ?? overviewFixture, applications: extra?.applicationRisks ?? [],
        })),
        applicationRiskRead: live?.applicationRiskReport ?? (async () => extra?.applicationRisks ?? []),
        overviewRead: live?.overview ? signal => live.overview(signal) : async () => extra?.overview ?? overviewFixture,
      });
    }
    if (includes('discovery')) {
      for (const tab of Object.keys(discoveryFixtureTypes) as (keyof typeof discoveryFixtureTypes)[]) {
        registerAssetList(scope, {
          scopedRoute: {
            path: `/api/discovery/${tab}`,
            type: live || env.BFF_FIXTURE_DISCOVERY_ASSETS === '1' ? discoveryFixtureTypes[tab] : undefined,
            ...(!live && { demo: true }),
          },
          authorize: authorizeDiscovery,
          read: live ? (query, signal) => live.discovery(tab, query, signal)
            : (query, signal) => listDiscoveryFixtureAssets(query, signal, extra?.discovery),
        });
      }
    }
    if (includes('overview')) {
      registerOverview(scope, {
        authorize: cookie => authorizeSection(async () => {
          const subject = await resolveSubject(cookie);
          return subject ? overviewPolicy(subject) : 'unauthenticated';
        }, flags, overviewSection),
        read: live ? (_cookie, signal) => live.overview(signal) : () => extra?.overview ?? overviewFixture,
        readDetails: live?.overviewDetails ?? (() => extra?.overviewDetails),
        demo: !live && env.BFF_FIXTURE_OVERVIEW_DEMO === '1' ? extra?.demo ?? {
          pqc_readiness_score: 42,
          inventory_by_quantum_status: [
            { quantum_status: 'Vulnerable', asset_count: 1 },
            { quantum_status: 'Resistant', asset_count: 0 },
            { quantum_status: 'Review', asset_count: 2 },
          ],
        } : undefined,
      });
    }
    if (includes('inventory')) {
      const fallbackInventoryOptions = extra ? fixtureInventoryOptions(extra) : {
        type: [...new Set(inventory.details.map(item => item.type))],
        application: [...new Set(inventory.pages.flatMap(({ response }) => response.items.map(item => item.application)))],
      };
      registerAssetFilterOptions(scope, {
        authorize: cookie => inventoryDecision(cookie, 'inventory:list', { workspaceId: fixtureAnalyst.workspaceId }),
        read: live?.inventoryOptions ?? (async () => fallbackInventoryOptions),
        demo: !live,
      });
      registerAssetList(scope, {
        authorize: async cookie => inventoryDecision(cookie, 'inventory:list', {
          workspaceId: (await resolveSubject(cookie))?.workspaceId ?? '',
        }),
        inventoryPreview: !live && extra ? fixtureInventoryOptions(extra) : undefined,
        liveInventory: live !== undefined,
        read: live?.assets ?? ((query, signal) => listFixtureAssets(query, signal, extra)),
      });

      registerAssetDetail(scope, {
        authorize: async (cookie, assetId) => inventoryDecision(cookie, 'inventory:read', {
          workspaceId: (await resolveSubject(cookie))?.workspaceId ?? '',
          assetId,
        }),
        read: live?.asset ?? (assetId => getFixtureAsset(assetId, extra)),
      });
    }

    if (pilot) return;
    scope.get('/api/config/features', async (request, reply) => {
      if (!await resolveSubject(request.headers.cookie)) return sendPublicError(reply, request.id, 401);
      return flags;
    });

    scope.get('/api/navigation/access', async (request, reply) => {
      const subject = await resolveSubject(request.headers.cookie);
      if (!subject) return sendPublicError(reply, request.id, 401);

      const decisions = sectionDecisions(() => false);
      for (const section of sectionFlags) {
        const evaluate = navigationPolicy[section];
        if (!evaluate) continue;
        const decision = await evaluate(subject);
        if (decision === 'unavailable') return sendPublicError(reply, request.id, 503);
        decisions[section] = decision === 'permit';
      }
      return decisions;
    });
  });

  return {
    app,
    port: config.port,
    async accessInventory(cookie: string | undefined, action: string, resource: PolicyResource) {
      const scope = { ...resource };
      const decision = await inventoryDecision(cookie, action, scope);
      if (decision !== 'permit') return { decision };
      return { decision, data: scope.assetId ? structuredClone(getFixtureAsset(scope.assetId, extra)) : readFixtureInventory(scope) };
    },
  };
}

function fixtureOrigin(value: string): string {
  try {
    const url = new URL(value);
    if (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      (url.hostname === 'localhost' || url.hostname === '127.0.0.1') &&
      url.origin === value
    ) {
      return url.origin;
    }
  } catch {
    // Use the same safe configuration error for invalid URLs.
  }
  throw new Error('BFF_FIXTURE_ORIGIN must be a canonical loopback HTTP or HTTPS origin.');
}
