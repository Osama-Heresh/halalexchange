import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _halalExchangePgPool: Pool | undefined;
}

export function isPostgresConfigured(): boolean {
  return Boolean(
    process.env['SQL_HOST'] &&
      process.env['SQL_USER'] &&
      process.env['SQL_PASSWORD'] &&
      process.env['SQL_DB_NAME'],
  );
}

export function getPool(): Pool {
  if (!isPostgresConfigured()) {
    throw new Error('PostgreSQL is not configured (missing SQL_HOST, SQL_USER, SQL_PASSWORD, or SQL_DB_NAME).');
  }

  if (!global._halalExchangePgPool) {
    global._halalExchangePgPool = new Pool({
      host: process.env['SQL_HOST'],
      user: process.env['SQL_USER'],
      password: process.env['SQL_PASSWORD'],
      database: process.env['SQL_DB_NAME'],
      max: 10,
      connectionTimeoutMillis: 15000,
    });

    global._halalExchangePgPool.on('error', (err) => {
      console.error('Unexpected error on idle PostgreSQL pool client:', err);
    });
  }

  return global._halalExchangePgPool;
}

export function getDb() {
  return drizzle(getPool(), { schema });
}

export async function checkPostgresConnectivity(): Promise<{
  configured: boolean;
  connected: boolean;
  error?: string;
}> {
  if (!isPostgresConfigured()) {
    return {
      configured: false,
      connected: false,
      error: 'PostgreSQL environment variables (SQL_HOST, SQL_USER, SQL_PASSWORD, SQL_DB_NAME) are not configured.',
    };
  }

  try {
    const pool = getPool();
    await pool.query('SELECT 1 AS ok');
    return { configured: true, connected: true };
  } catch (err) {
    return {
      configured: true,
      connected: false,
      error: err instanceof Error ? err.message : 'PostgreSQL connection check failed.',
    };
  }
}
