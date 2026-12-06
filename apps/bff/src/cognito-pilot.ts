import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import type { FastifyInstance } from 'fastify';
import { pilotCognito, pilotIssuer, verifyCognitoLogin } from './cognito-smoke';
import { completeAnalystLogin } from './complete-analyst-login';
import { createDynamoAuthStores } from './dynamo-auth-store';
import { sendPublicError } from './errors';
import { createLiveSessionService, type LiveSession } from './live-session';
import { loadFeatureFlags, sectionDecisions, type SectionFlag } from './navigation';
import { registerAssetList } from './asset-list';
import { registerAssetDetail } from './asset-detail';

export const hostedPilotWorkspace = 'pilot-workspace';
const inventoryFlag = 'nav.cryptobom';

const analystGroup = 'CipherCtrlAnalysts';

function permitsPilotSession(session: LiveSession, issuer: string) {
  return session.role === 'analyst' && session.workspaceId === hostedPilotWorkspace &&
    session.cognitoAuthorization?.group === analystGroup && session.cognitoAuthorization.issuer === issuer;
}

interface PilotInventory {
  list: Parameters<typeof registerAssetList>[1]['read'];
  detail: (assetId: string) => ReturnType<Parameters<typeof registerAssetDetail>[1]['read']>;
  filterOptions: Parameters<typeof registerAssetList>[1]['inventoryPreview'];
}

export function configureLocalPilot(env: NodeJS.ProcessEnv, inventory?: PilotInventory) {
  if (env.BFF_COGNITO_PILOT === undefined) return undefined;
  if (env.BFF_COGNITO_PILOT !== '1' || env.NODE_ENV !== 'development' || env.BFF_COGNITO_SMOKE !== undefined) {
    throw new Error('BFF_COGNITO_PILOT requires development and a separate process from smoke mode.');
  }
  const domain = env.BFF_COGNITO_DOMAIN;
  const clientId = env.BFF_COGNITO_CLIENT_ID;
  const issuer = env.BFF_COGNITO_ISSUER;
  if (domain === undefined && clientId === undefined && issuer === undefined) {
    return configurePilot(env, pilotCognito.callbackUrl, inventory, undefined, true);
  }
  if (!domain?.trim() || !clientId?.trim() || !issuer?.trim()) {
    throw new Error('Set BFF_COGNITO_DOMAIN, BFF_COGNITO_CLIENT_ID and BFF_COGNITO_ISSUER together.');
  }
  const domainUrl = new URL(domain.trim());
  const issuerUrl = new URL(issuer.trim());
  if (domainUrl.protocol !== 'https:' || domainUrl.href !== domainUrl.origin + '/' ||
      issuerUrl.protocol !== 'https:' || issuerUrl.href !== issuerUrl.origin + issuerUrl.pathname ||
      issuerUrl.pathname === '/' || issuerUrl.pathname.endsWith('/')) {
    throw new Error('Use an HTTPS Cognito domain origin and an HTTPS pool issuer URL without a trailing slash.');
  }
  return configurePilot(env, pilotCognito.callbackUrl, inventory, {
    domain: domainUrl.origin,
    clientId: clientId.trim(),
    issuer: issuerUrl.href,
  }, true);
}

export function configurePilot(
  env: NodeJS.ProcessEnv,
  callbackUrl: string,
  inventory?: PilotInventory,
  cognito = { domain: pilotCognito.domain, clientId: pilotCognito.clientId, issuer: pilotIssuer },
  localHttpCookies = false,
) {
  const settings = { domain: cognito.domain, clientId: cognito.clientId, callbackUrl };
  const secret = env.BFF_COGNITO_CLIENT_SECRET;
  if (!secret?.trim()) {
    throw new Error('BFF_COGNITO_CLIENT_SECRET is required.');
  }
  const sessionEnv = { ...env, BFF_COGNITO_ISSUER: cognito.issuer };
  const access = configurePilotSessions(sessionEnv, localHttpCookies);
  const sessions = access.sessions;
  const { transactions } = createDynamoAuthStores(access.client, env.BFF_AUTH_TABLE!);
  const resolveIdentity = async (_accessToken: string, _signal: AbortSignal, subjectID: string) => ({
    subjectID, displayName: 'Pilot Analyst', role: 'analyst', workspaceIds: [hostedPilotWorkspace],
    cognitoAuthorization: { group: analystGroup, issuer: cognito.issuer },
  });
  const completeLogin = completeAnalystLogin(async input => {
    const verified = await verifyCognitoLogin(settings, cognito.issuer, secret, input);
    if (verified && !verified.groups.includes(analystGroup)) {
      input.reportRejection?.('group_not_allowed');
      return undefined;
    }
    return verified;
  }, resolveIdentity, sessions);
  return {
    login: { settings, store: transactions, completeLogin, localHttpCookies },
    permitsFixture: access.permitsFixture,
    attach(app: FastifyInstance, fixtureSections?: ReadonlySet<SectionFlag>) {
      app.addHook('onClose', () => { access.client.destroy(); });
      registerPilotSessionRoutes(app, sessions, sessionEnv, inventory, fixtureSections, new URL(callbackUrl).origin, settings);
    },
  };
}

export function configurePilotSessions(env: NodeJS.ProcessEnv, localHttpCookies = false) {
  const issuer = env.BFF_COGNITO_ISSUER ?? pilotIssuer;
  const table = env.BFF_AUTH_TABLE;
  if (!table?.trim()) {
    throw new Error('BFF_AUTH_TABLE is required.');
  }
  const client = new DynamoDBClient({ region: env.BFF_AUTH_REGION ?? 'eu-west-1' });
  const { sessions: store } = createDynamoAuthStores(client, table);
  const sessions = createLiveSessionService(store, env, Date.now, localHttpCookies);
  return {
    client,
    sessions,
    close: () => client.destroy(),
    async permitsFixture(cookie: string | undefined) {
      const session = await sessions.read(cookie);
      return session !== undefined && permitsPilotSession(session, issuer);
    },
  };
}

export function registerPilotSessionRoutes(
  app: FastifyInstance,
  sessions: ReturnType<typeof createLiveSessionService>,
  env: NodeJS.ProcessEnv,
  inventory?: PilotInventory,
  fixtureSections?: ReadonlySet<SectionFlag>,
  appOrigin = new URL(pilotCognito.callbackUrl).origin,
  cognito = pilotCognito,
) {
  const flags = loadFeatureFlags(env);
  const issuer = env.BFF_COGNITO_ISSUER ?? pilotIssuer;
  const isAllowed = (session: LiveSession) => permitsPilotSession(session, issuer);
  const authorizeInventory = async (cookie: string | undefined) => {
    const session = await sessions.read(cookie);
    if (!session) return 'unauthenticated' as const;
    return inventory !== undefined && isAllowed(session) && flags[inventoryFlag] ? 'permit' as const : 'deny' as const;
  };
  const logout = new URL('/logout', cognito.domain);
  logout.searchParams.set('client_id', cognito.clientId);
  logout.searchParams.set('logout_uri', appOrigin + '/login');
  app.register(async scope => {
    scope.addHook('onRequest', (request, reply, done) => {
      reply.header('cache-control', 'no-store').header('referrer-policy', 'no-referrer');
      if (request.headers.host !== new URL(appOrigin).host) return sendPublicError(reply, request.id, 403);
      done();
    });
    scope.get('/api/session', async (request, reply) => {
      const session = await sessions.read(request.headers.cookie);
      if (!session || !isAllowed(session)) return sendPublicError(reply, request.id, 401);
      const { subjectID, workspaceId, role, displayName, csrfToken, hardExpiry } = session;
      return { subjectID, workspaceId, role, displayName, csrfToken, expiresAt: new Date(hardExpiry).toISOString() };
    });
    scope.get('/api/navigation/access', async (request, reply) => {
      const session = await sessions.read(request.headers.cookie);
      if (!session || !isAllowed(session)) return sendPublicError(reply, request.id, 401);
      return sectionDecisions(section => fixtureSections?.has(section) ?? (inventory !== undefined && section === inventoryFlag));
    });
    scope.get('/api/config/features', async (request, reply) => {
      const session = await sessions.read(request.headers.cookie);
      if (!session || !isAllowed(session)) return sendPublicError(reply, request.id, 401);
      return flags;
    });
    if (inventory) {
      registerAssetList(scope, { authorize: authorizeInventory, read: inventory.list, inventoryPreview: inventory.filterOptions });
      registerAssetDetail(scope, { authorize: authorizeInventory, read: assetId => inventory.detail(assetId) });
    }
    scope.post('/api/auth/logout', async (request, reply) => {
      if (request.headers.origin !== appOrigin) return sendPublicError(reply, request.id, 403);
      if (!await sessions.signOut(request.headers.cookie, request.headers['x-csrf-token'])) {
        return sendPublicError(reply, request.id, 403);
      }
      return reply.header('set-cookie', sessions.expiredCookie())
        .send({ continueTo: '/api/auth/signed-out' });
    });
    scope.get('/api/auth/signed-out', async (_request, reply) => reply.redirect(logout.href, 303));
  });
}
