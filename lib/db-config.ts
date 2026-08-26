// lib/db-config.ts

/**
 * One source of truth for the connection.
 *
 * Prisma 7 splits this awkwardly: the CLI reads DATABASE_URL through
 * prisma.config.ts, while the runtime adapter needs discrete pool
 * fields. Keeping two sets of env vars in sync is a trap — migrations
 * hit the hosted database while the app quietly talks to localhost.
 *
 * So: parse the same URL the CLI uses.
 */

export type PoolConfig = {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  connectionLimit: number;
  connectTimeout: number;
  ssl?: boolean | { rejectUnauthorized: boolean };
};

export function poolConfigFromEnv(): PoolConfig {
  const raw = process.env.DATABASE_URL;

  if (!raw) {
    throw new Error("DATABASE_URL is not set");
  }

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("DATABASE_URL is not a valid connection string");
  }

  // Hosted MySQL almost always requires TLS. Opt out explicitly with
  // DB_SSL=false for a local server that doesn't speak it.
  const wantsSsl =
    process.env.DB_SSL === "true" ||
    (process.env.DB_SSL !== "false" &&
      url.hostname !== "localhost" &&
      url.hostname !== "127.0.0.1");

        const verifyCert = process.env.DB_SSL_VERIFY === "true";

  return {
    host: url.hostname,
    port: url.port ? Number(url.port) : 3306,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.replace(/^\//, ""),
    connectionLimit: Number(process.env.DB_POOL_LIMIT ?? 5),
    // A remote host takes longer to answer than a local socket
    connectTimeout: Number(process.env.DB_CONNECT_TIMEOUT ?? 20_000),
    ...(wantsSsl ? { ssl: { rejectUnauthorized: verifyCert } } : {}),
  };
}