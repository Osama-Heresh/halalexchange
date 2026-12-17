export interface ServerRuntimeConfig {
  port: number;
  nodeEnv: string;
  executionMode: 'DEMO_ONLY';
  custodyEnabled: false;
  marginEnabled: false;
  geminiConfigured: boolean;
  redisConfigured: boolean;
  objectStorageConfigured: boolean;
  objectStorageBucket: string | null;
  initialPlatformOwnerEmail: string | null;
}

let warnedDemoAlias = false;

export function getServerConfig(): ServerRuntimeConfig {
  const rawMode = process.env['EXCHANGE_EXECUTION_MODE']?.trim();
  const normalizedMode = rawMode?.toUpperCase();
  if (normalizedMode && normalizedMode !== 'DEMO_ONLY' && normalizedMode !== 'DEMO') {
    throw new Error(
      `FATAL EXECUTION GUARD: EXCHANGE_EXECUTION_MODE="${rawMode}" is prohibited in Phase 1. Must be "DEMO_ONLY".`,
    );
  }
  if (normalizedMode === 'DEMO' && !warnedDemoAlias) {
    warnedDemoAlias = true;
    console.warn(
      'Notice: EXCHANGE_EXECUTION_MODE="DEMO" detected in environment; enforcing runtime executionMode="DEMO_ONLY" (live trading, custody, withdrawals, margin, and leverage remain disabled).',
    );
  }
  const nodeEnv = process.env['NODE_ENV'] ?? 'development';
  const rawPort = process.env['PORT'];
  const parsedPort = Number.parseInt(rawPort ?? '3000', 10);
  const effectivePort =
    nodeEnv !== 'production' && rawPort === '8080'
      ? 3000
      : Number.isFinite(parsedPort) && parsedPort > 0
        ? parsedPort
        : 3000;
  const bucket = process.env['OBJECT_STORAGE_BUCKET']?.trim() || null;
  const redisUrl = process.env['REDIS_URL']?.trim() || null;
  const ownerEmail = process.env['INITIAL_PLATFORM_OWNER_EMAIL']?.trim().toLowerCase() || null;

  return {
    port: effectivePort,
    nodeEnv,
    // Hard-locked to DEMO_ONLY until approved exchange partner and regulatory authorization
    executionMode: 'DEMO_ONLY',
    custodyEnabled: false,
    marginEnabled: false,
    geminiConfigured: Boolean(
      process.env['GEMINI_API_KEY'] && process.env['GEMINI_API_KEY'] !== 'MY_GEMINI_API_KEY',
    ),
    redisConfigured: Boolean(redisUrl),
    objectStorageConfigured: Boolean(bucket),
    objectStorageBucket: bucket,
    initialPlatformOwnerEmail: ownerEmail,
  };
}
