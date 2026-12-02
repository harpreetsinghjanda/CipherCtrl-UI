import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import type { FastifyInstance } from 'fastify';
import { pilotCognito, pilotIssuer, verifyCognitoLogin } from './cognito-smoke';
import { completeAnalystLogin } from './complete-analyst-login';
import { createDynamoAuthStores } from './dynamo-auth-store';
import { sendPublicError } from './errors';
import { createLiveSessionService } from './live-session';
import { loadFeatureFlags, sectionDecisions, type SectionFlag } from './navigation';
import { registerAssetList } from './asset-list';
import { registerAssetDetail } from './asset-detail';

export const hostedPilotWorkspace = 'pilot-workspace';
const inventoryFlag = 'nav.cryptobom';

function configuredPilotSubjects(env: NodeJS.ProcessEnv) {
  const configured = env.BFF_COGNITO_PILOT_SUBJECTS ?? env.BFF_COGNITO_PILOT_SUBJECT ?? '';
  if (!configured.trim()) return new Set<string>();
  const values = configured.split(',').map(subject => subject.trim());
  if (values.some(subject => !subject) || new Set(values).size !== values.length) {
    throw new Error('BFF_COGNITO_PILOT_SUBJECTS must contain a comma-separated list of unique Cognito sub values.');
  }
  return new Set(values);
}

interface PilotInventory {
  list: Parameters<typeof registerAssetList>[1]['read'];
  detail: Parameters<typeof registerAssetDetail>[1]['read'];
  filterOptions: Parameters<typeof registerAssetList>[1]['inventoryPreview'];
}

export function configureLocalPilot(env: NodeJS.ProcessEnv, inventory?: PilotInventory) {
  if (env.BFF_COGNITO_PILOT === undefined) return undefined;
  if (env.BFF_COGNITO_PILOT !== '1' || env.NODE_ENV !== 'development' || env.BFF_COGNITO_SMOKE !== undefined) {
    throw new Error('BFF_COGNITO_PILOT requires development and a separate process from smoke mode.');
  }
  return configurePilot(env, pilotCognito.callbackUrl, inventory);
}

export function configurePilot(
  env: NodeJS.ProcessEnv,
  callbackUrl: string,
  inventory?: PilotInventory,
  cognito = { domain: pilotCognito.domain, clientId: pilotCognito.clientId, issuer: pilotIssuer },
) {
  const settings = { domain: cognito.domain, clientId: cognito.clientId, callbackUrl };
  const secret = env.BFF_COGNITO_CLIENT_SECRET;
  if (!secret?.trim()) {
    throw new Error('BFF_COGNITO_CLIENT_SECRET, BFF_COGNITO_PILOT_SUBJECTS and BFF_AUTH_TABLE are required.');
  }
  const access = configurePilotSessions(env);
  const subjects = configuredPilotSubjects(env);
  const sessions = access.sessions;
  const { transactions } = createDynamoAuthStores(access.client, env.BFF_AUTH_TABLE!);
  // The mock is scoped to an explicitly selected and verified Cognito account.
  const resolveIdentity = async (_accessToken: string, _signal: AbortSignal, subjectID: string) =>
    subjects.has(subjectID)
      ? { subjectID, displayName: 'Pilot Analyst', role: 'analyst', workspaceIds: [hostedPilotWorkspace] }
      : undefined;
  const completeLogin = completeAnalystLogin(async input => {
    const verified = await verifyCognitoLogin(settings, cognito.issuer, secret, input);
    return verified && subjects.has(verified.subject) ? verified : undefined;
  }, resolveIdentity, sessions);
  return {
    login: { settings, store: transactions, completeLogin },
    permitsFixture: access.permitsFixture,
    attach(app: FastifyInstance, fixtureSections?: ReadonlySet<SectionFlag>) {
      app.addHook('onClose', () => { access.client.destroy(); });
      registerPilotSessionRoutes(app, sessions, env, inventory, fixtureSections, new URL(callbackUrl).origin, settings);
    },
  };
}

export function configurePilotSessions(env: NodeJS.ProcessEnv) {
  const subjects = configuredPilotSubjects(env);
  const table = env.BFF_AUTH_TABLE;
  if (!subjects.size || !table?.trim()) {
    throw new Error('BFF_COGNITO_PILOT_SUBJECTS and BFF_AUTH_TABLE are required.');
  }
  const client = new DynamoDBClient({ region: env.BFF_AUTH_REGION ?? 'eu-west-1' });
  const { sessions: store } = createDynamoAuthStores(client, table);
  const sessions = createLiveSessionService(store, env);
  return {
    client,
    sessions,
    close: () => client.destroy(),
    async permitsFixture(cookie: string | undefined) {
      const session = await sessions.read(cookie);
      return session !== undefined && subjects.has(session.subjectID) && session.workspaceId === hostedPilotWorkspace && session.role === 'analyst';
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
  const allowedSubjects = configuredPilotSubjects(env);
  const isAllowed = (session: NonNullable<Awaited<ReturnType<typeof sessions.read>>>) =>
    allowedSubjects.has(session.subjectID);
  const mayReadInventory = (session: NonNullable<Awaited<ReturnType<typeof sessions.read>>>) =>
    isAllowed(session) && session.role === 'analyst' && session.workspaceId === hostedPilotWorkspace;
  const authorizeInventory = async (cookie: string | undefined) => {
    const session = await sessions.read(cookie);
    if (!session) return 'unauthenticated' as const;
    return inventory !== undefined && mayReadInventory(session) && flags[inventoryFlag] ? 'permit' as const : 'deny' as const;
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
      return sectionDecisions(section => mayReadInventory(session) && (fixtureSections?.has(section) ?? (inventory !== undefined && section === inventoryFlag)));
    });
    scope.get('/api/config/features', async (request, reply) => {
      const session = await sessions.read(request.headers.cookie);
      if (!session || !isAllowed(session)) return sendPublicError(reply, request.id, 401);
      return flags;
    });
    if (inventory) {
      registerAssetList(scope, { authorize: authorizeInventory, read: inventory.list, inventoryPreview: inventory.filterOptions });
      registerAssetDetail(scope, { authorize: authorizeInventory, read: inventory.detail });
    }
    scope.post('/api/auth/logout', async (request, reply) => {
      if (request.headers.origin !== appOrigin) return sendPublicError(reply, request.id, 403);
      if (!await sessions.signOut(request.headers.cookie, request.headers['x-csrf-token'])) {
        return sendPublicError(reply, request.id, 403);
      }
      return reply.header('set-cookie', '__Host-cc_session=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax')
        .send({ continueTo: '/api/auth/signed-out' });
    });
    scope.get('/api/auth/signed-out', async (_request, reply) => reply.redirect(logout.href, 303));
  });
}
