import { listenLocally } from '../src/server';
import { buildFixtureBff } from './app';
import { buildBff } from '../src/app';
import { loadStandardBffConfig } from '../src/config';
import { configureLocalPilot } from '../src/cognito-pilot';
import { loadPlatformApiSettings, PlatformApiClient } from '../src/platform-api';
import { projectPlatformRunRows } from '../src/discovery-runs';
import type { SectionFlag } from '../src/navigation';

async function start(): Promise<void> {
  if (process.env.BFF_COGNITO_PILOT !== undefined) {
    const config = loadStandardBffConfig(process.env);
    const sections = new Set<SectionFlag>(['nav.overview', 'nav.discovery', 'nav.cryptobom', 'nav.graph', 'nav.reports', 'nav.risk', 'nav.integrations']);
    const env = { ...process.env };
    for (const section of sections) env['BFF_FLAG_NAV_' + section.slice(4).toUpperCase()] ??= 'true';
    const pilot = configureLocalPilot(env);
    if (!pilot) throw new Error('BFF_COGNITO_PILOT configuration is missing.');
    const apiMode = env.BFF_PLATFORM_API_MODE ?? 'mock';
    if (apiMode !== 'mock' && apiMode !== 'live') throw new Error('BFF_PLATFORM_API_MODE must be mock or live.');
    let platformApi: PlatformApiClient | undefined;
    if (apiMode === 'live') {
      const settings = loadPlatformApiSettings(env);
      if (!settings) throw new Error('Live platform API configuration is incomplete.');
      platformApi = new PlatformApiClient(settings);
    }
    const app = buildBff(config, undefined, pilot.login);
    pilot.attach(app, sections);
    buildFixtureBff({ ...env, BFF_FIXTURE_OVERVIEW_DEMO: '1', BFF_FIXTURE_DISCOVERY_ASSETS: '1',
      BFF_FIXTURE_GRAPH: '1', BFF_FIXTURE_RISK: '1' }, Date.now, {
      app,
      permitsFixture: pilot.permitsFixture,
      ...(platformApi && {
        overviewIsLive: true,
        readOverview: async (cookie, signal) => {
          if (!await pilot.permitsFixture(cookie)) throw new Error('Session is not authorized.');
          return platformApi!.getOverview(signal);
        },
        readRuns: async (cookie, offset, limit, signal) => {
          if (!await pilot.permitsFixture(cookie)) throw new Error('Session is not authorized.');
          return projectPlatformRunRows(await platformApi!.getWorkspaceResource('runs', signal, { limit, offset }));
        },
        readGraph: async (cookie, signal) => {
          if (!await pilot.permitsFixture(cookie)) throw new Error('Session is not authorized.');
          return platformApi!.getWorkspaceResource('graph', signal, { limit: 200 });
        },
        readIntegrations: async (cookie, signal) => {
          if (!await pilot.permitsFixture(cookie)) throw new Error('Session is not authorized.');
          const [connectors, sources] = await Promise.all([
            platformApi!.getWorkspaceResource('connectors', signal),
            platformApi!.getWorkspaceResource('sources', signal),
          ]);
          return { connectors, sources };
        },
      }),
    });
    if (platformApi) app.addHook('onClose', () => { platformApi?.close(); });
    await listenLocally(app, config.port);
    return;
  }
  if (process.env.BFF_PLATFORM_API_MODE === 'live') {
    throw new Error('Live platform API mode requires BFF_COGNITO_PILOT=1; fixture-only sessions cannot call the API.');
  }
  const { app, port } = buildFixtureBff(process.env);
  await listenLocally(app, port);
}

void start().catch((error: unknown) => {
  const reason = error instanceof Error && error.message.startsWith('BFF_')
    ? error.message
    : 'Fixture BFF could not start.';
  console.error(reason);
  process.exitCode = 1;
});
