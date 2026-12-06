import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';

const maxResponseBytes = 1024 * 1024;
const maxCbomResponseBytes = 4 * maxResponseBytes;

export interface PlatformApiSettings {
  readonly origin: string;
  readonly workspace: string;
  readonly secretId: string;
  readonly region: string;
}

export class UpstreamTimeoutError extends Error {}
export class UpstreamResponseError extends Error {
  constructor(readonly status?: number) { super(); }
}

export type PlatformApiResource = 'reports/overview' | 'runs' | 'observations' | 'endpoints' | 'certificates' |
  'keys' | 'graph' | 'connectors' | 'sources' | 'assets' | 'crypto-assets' | 'applications' | 'reports/coverage' | 'cbom' | 'risk/assets' |
  'risk/applications' | 'history/readiness' |
  'correlations' |
  `assets/${string}` | `risk/assets/${string}`;

export function loadPlatformApiSettings(env: NodeJS.ProcessEnv): PlatformApiSettings | undefined {
  const values = [env.BFF_PLATFORM_API_ORIGIN, env.BFF_PLATFORM_API_WORKSPACE, env.BFF_PLATFORM_API_KEY_SECRET_ID];
  if (values.every(value => value === undefined || value === '')) return undefined;
  if (values.some(value => !value?.trim())) throw new Error('Platform API origin, workspace, and key secret must be configured together.');

  let origin: URL;
  try {
    origin = new URL(env.BFF_PLATFORM_API_ORIGIN!);
  } catch {
    throw new Error('BFF_PLATFORM_API_ORIGIN must be a valid HTTPS origin.');
  }
  const localHttp = env.NODE_ENV === 'development' && env.BFF_COGNITO_PILOT === '1' &&
    !env.AWS_LAMBDA_FUNCTION_NAME && origin.protocol === 'http:' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname);
  if ((origin.protocol !== 'https:' && !localHttp) || origin.origin !== env.BFF_PLATFORM_API_ORIGIN ||
      origin.username || origin.password || origin.search || origin.hash) {
    throw new Error('BFF_PLATFORM_API_ORIGIN must be a canonical HTTPS origin; HTTP is allowed only for a local loopback development BFF.');
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,62}$/.test(env.BFF_PLATFORM_API_WORKSPACE!)) {
    throw new Error('BFF_PLATFORM_API_WORKSPACE is invalid.');
  }
  return {
    origin: origin.origin,
    workspace: env.BFF_PLATFORM_API_WORKSPACE!,
    secretId: env.BFF_PLATFORM_API_KEY_SECRET_ID!,
    region: env.AWS_REGION ?? env.BFF_AUTH_REGION ?? 'eu-west-1',
  };
}

export class PlatformApiClient {
  private readonly secrets: SecretsManagerClient;
  private keyPromise?: Promise<string>;
  private keyCachedAt = 0;

  constructor(private readonly settings: PlatformApiSettings, private readonly fetchImpl: typeof fetch = fetch) {
    this.secrets = new SecretsManagerClient({ region: settings.region });
  }

  async getOverview(signal: AbortSignal): Promise<unknown> {
    const parsed = await this.getWorkspaceResource('reports/overview', signal);
    // The request path and bearer key scope the workspace. Its response field is a display name.
    if (!isRecord(parsed)) throw new UpstreamResponseError();
    return parsed;
  }

  async getWorkspaceResource(resource: PlatformApiResource, signal: AbortSignal,
    query: Readonly<Record<string, string | number | boolean | undefined>> = {}): Promise<unknown> {
    const apiKey = await this.apiKey(signal);
    const url = new URL(`/v1/workspaces/${encodeURIComponent(this.settings.workspace)}/${resource}`, this.settings.origin);
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: 'GET',
        headers: { authorization: `Bearer ${apiKey}`, accept: 'application/json' },
        signal,
        redirect: 'error',
      });
    } catch (error) {
      if (signal.aborted || (error instanceof Error && error.name === 'TimeoutError')) throw new UpstreamTimeoutError();
      throw new UpstreamResponseError();
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new UpstreamResponseError(response.status);
    }
    let body: string;
    try {
      body = await readBoundedBody(response, signal, resource === 'cbom' ? maxCbomResponseBytes : maxResponseBytes);
    } catch (error) {
      if (signal.aborted) throw new UpstreamTimeoutError();
      throw error;
    }
    try {
      return JSON.parse(body) as unknown;
    } catch {
      throw new UpstreamResponseError();
    }
  }

  close(): void {
    this.secrets.destroy();
  }

  private async apiKey(signal: AbortSignal): Promise<string> {
    if (this.keyPromise && Date.now() - this.keyCachedAt < 5 * 60_000) return this.keyPromise;
    if (this.keyPromise) this.keyPromise = undefined;
    this.keyPromise ??= this.secrets.send(new GetSecretValueCommand({ SecretId: this.settings.secretId }), { abortSignal: signal })
      .then(result => {
        const value = result.SecretString;
        if (!value || !value.startsWith(`cck_${this.settings.workspace}.`) || value.length > 4096) {
          throw new Error('Invalid workspace API key secret.');
        }
        this.keyCachedAt = Date.now();
        return value;
      }).catch(error => {
        this.keyPromise = undefined;
        this.keyCachedAt = 0;
        if (signal.aborted) throw new UpstreamTimeoutError();
        throw error;
      });
    return this.keyPromise;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function readBoundedBody(response: Response, signal: AbortSignal, maxBytes: number): Promise<string> {
  const declared = response.headers.get('content-length');
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > maxBytes)) throw new UpstreamResponseError();
  if (!response.body) throw new UpstreamResponseError();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) throw new UpstreamResponseError();
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const output = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { output.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder('utf-8', { fatal: true }).decode(output);
}
