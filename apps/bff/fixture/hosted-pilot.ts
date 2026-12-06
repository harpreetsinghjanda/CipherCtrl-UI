import { createHash, timingSafeEqual } from 'node:crypto';
import { CognitoIdentityProviderClient, DescribeUserPoolClientCommand } from '@aws-sdk/client-cognito-identity-provider';
import type { APIGatewayProxyEventV2, Context } from 'aws-lambda';
import { buildBff } from '../src/app';
import { configurePilot, configurePilotSessions } from '../src/cognito-pilot';
import { loadStandardBffConfig } from '../src/config';
import { loadPlatformApiSettings, PlatformApiClient } from '../src/platform-api';
import { createLambdaHandler } from '../src/lambda';
import { platformReadModels } from '../src/platform-read-models';
import type { SectionFlag } from '../src/navigation';
import { buildFixtureBff } from './app';
import { isHostedDomain } from './hosted-domain';

const sections = new Set<SectionFlag>([
  'nav.overview', 'nav.discovery', 'nav.cryptobom', 'nav.graph', 'nav.reports', 'nav.risk', 'nav.integrations',
]);
const hash = (value: string) => createHash('sha256').update(value).digest();
let proxy: ReturnType<typeof createLambdaHandler> | undefined;

export function pilotRequestHeaders(incoming: APIGatewayProxyEventV2['headers'], secret: string, host: string) {
  const supplied = incoming['x-cc-pilot-origin'];
  if (!secret || !supplied || !timingSafeEqual(hash(supplied), hash(secret))) return undefined;
  const headers: APIGatewayProxyEventV2['headers'] = { ...incoming, host };
  delete headers['x-cc-pilot-origin'];
  return headers;
}

async function hostedLogin(env: NodeJS.ProcessEnv, callback: string) {
  const pool = env.BFF_COGNITO_USER_POOL;
  if (!pool) return configurePilot(env, callback);
  const clientId = env.BFF_COGNITO_CLIENT_ID;
  const domain = env.BFF_COGNITO_DOMAIN;
  const issuer = env.BFF_COGNITO_ISSUER;
  if (!clientId || !domain || !issuer) throw new Error('Hosted Cognito configuration incomplete.');

  const client = new CognitoIdentityProviderClient({ region: env.BFF_AUTH_REGION });
  try {
    const response = await client.send(new DescribeUserPoolClientCommand({ UserPoolId: pool, ClientId: clientId }), {
      abortSignal: AbortSignal.timeout(4_000),
    });
    return configurePilot({ ...env, BFF_COGNITO_CLIENT_SECRET: response.UserPoolClient?.ClientSecret },
      callback, undefined, { domain, issuer, clientId });
  } finally {
    client.destroy();
  }
}

export async function handler(event: APIGatewayProxyEventV2, context: Context) {
  const env = process.env;
  const domainValue = env.BFF_HOSTED_DOMAIN ?? 'all';
  if (!isHostedDomain(domainValue)) return { statusCode: 503, headers: { 'cache-control': 'no-store' }, body: 'Pilot domain configuration invalid.' };
  const domain = domainValue;
  const appOrigin = env.BFF_HOSTED_PILOT_ORIGIN;
  if (!appOrigin) return { statusCode: 503, headers: { 'cache-control': 'no-store' }, body: 'Pilot setup incomplete.' };
  const origin = new URL(appOrigin);
  if (env.BFF_HOSTED_PILOT !== '1' || origin.protocol !== 'https:' || origin.origin !== appOrigin ||
      !/^[a-z0-9]+\.cloudfront\.net$/.test(origin.hostname)) {
    return { statusCode: 503, headers: { 'cache-control': 'no-store' }, body: 'Pilot setup invalid.' };
  }
  const headers = pilotRequestHeaders(event.headers, env.BFF_HOSTED_PILOT_ORIGIN_SECRET ?? '', origin.host);
  if (!headers) return { statusCode: 403, headers: { 'cache-control': 'no-store' }, body: 'Access denied.' };

  if (!proxy) {
    const config = loadStandardBffConfig(env);
    const apiMode = env.BFF_PLATFORM_API_MODE ?? 'mock';
    if (apiMode !== 'mock' && apiMode !== 'live') {
      return { statusCode: 503, headers: { 'cache-control': 'no-store' }, body: 'Platform API mode is invalid.' };
    }
    let platformApi: PlatformApiClient | undefined;
    if (domain !== 'auth' && apiMode === 'live') {
      try {
        const settings = loadPlatformApiSettings(env);
        if (!settings) throw new Error('Platform API live configuration missing.');
        platformApi = new PlatformApiClient(settings);
      } catch {
        return { statusCode: 503, headers: { 'cache-control': 'no-store' }, body: 'Platform API configuration unavailable.' };
      }
    }
    const enabled = { ...env };
    for (const section of sections) enabled['BFF_FLAG_NAV_' + section.slice(4).toUpperCase()] ??= 'true';
    const hostedEnv = { ...enabled, BFF_FIXTURE_DATA: 'expanded', BFF_FIXTURE_OVERVIEW_DEMO: '1',
      BFF_FIXTURE_DISCOVERY_ASSETS: '1', BFF_FIXTURE_GRAPH: '1', BFF_FIXTURE_RISK: '1' };
    const needsLogin = domain === 'all' || domain === 'auth';
    let app: ReturnType<typeof buildBff>;
    let permitsFixture: (cookie: string | undefined) => Promise<boolean>;
    try {
      if (needsLogin) {
        const pilot = await hostedLogin(hostedEnv, appOrigin + '/api/auth/callback');
        app = buildBff(config, undefined, pilot.login);
        pilot.attach(app, sections);
        permitsFixture = pilot.permitsFixture;
      } else {
        const pilot = configurePilotSessions(hostedEnv);
        app = buildBff(config);
        app.addHook('onClose', () => { pilot.close(); });
        permitsFixture = pilot.permitsFixture;
      }
    } catch {
      platformApi?.close();
      return { statusCode: 503, headers: { 'cache-control': 'no-store' }, body: 'Pilot authentication unavailable.' };
    }
    if (domain !== 'auth') {
      const client = platformApi;
      if (client) app.addHook('onClose', () => { client.close(); });
      buildFixtureBff(hostedEnv, Date.now, {
        app, permitsFixture, expectedHost: origin.host, domain,
        live: client && platformReadModels(client),
      });
    }
    proxy = createLambdaHandler(app);
  }
  return proxy({ ...event, headers }, context);
}
