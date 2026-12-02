export interface BffConfig {
  readonly port: number;
  readonly logLevel: 'info' | 'warn' | 'error' | 'silent';
  readonly bodyLimit: number;
  readonly requestTimeout: number;
}

export function loadBffConfig(env: NodeJS.ProcessEnv): BffConfig {
  return {
    port: integerSetting(env, 'BFF_PORT', 3000, 1, 65535),
    logLevel: logLevel(env.BFF_LOG_LEVEL),
    bodyLimit: integerSetting(env, 'BFF_BODY_LIMIT_BYTES', 65536, 1, 1048576),
    requestTimeout: integerSetting(env, 'BFF_REQUEST_TIMEOUT_MS', 10000, 1, 30000),
  };
}

function integerSetting(
  env: NodeJS.ProcessEnv,
  key: string,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  const raw = env[key];
  if (raw === undefined) {
    return fallback;
  }

  const value = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new Error(`${key} must be an integer between ${minimum} and ${maximum}.`);
  }

  return value;
}

function logLevel(value: string | undefined): BffConfig['logLevel'] {
  switch (value) {
    case undefined:
    case 'info':
      return 'info';
    case 'warn':
    case 'error':
    case 'silent':
      return value;
    default:
      throw new Error('BFF_LOG_LEVEL must be info, warn, error, or silent.');
  }
}

export function loadStandardBffConfig(env: NodeJS.ProcessEnv): BffConfig {
  if (Object.keys(env).some(key => key.startsWith('BFF_FIXTURE_')) ||
      env.BFF_POLICY_MODE === 'fixture' || env.BFF_INVENTORY_MODE === 'fixture') {
    throw new Error('BFF_FIXTURE_ settings are valid only in the separate fixture runtime.');
  }
  if (env.BFF_UPSTREAM_ORIGIN !== undefined) {
    throw new Error('BFF_UPSTREAM_ORIGIN is not supported before live integration is approved.');
  }
  return loadBffConfig(env);
}
