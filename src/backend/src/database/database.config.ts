export function databasePoolMax(value: string | undefined): number {
  if (value === undefined) return 5;

  const max = Number(value);
  if (!Number.isSafeInteger(max) || max < 1) {
    throw new Error('DATABASE_POOL_MAX must be a positive integer');
  }

  return max;
}

export function databaseConnectionString(value: string | undefined): string {
  if (!value?.trim()) {
    throw new Error('DATABASE_URL is required; see docs/DatabaseSetup.md');
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('DATABASE_URL must be a valid PostgreSQL connection URL');
  }

  if (!['postgresql:', 'postgres:'].includes(url.protocol) || !url.hostname) {
    throw new Error('DATABASE_URL must be a valid PostgreSQL connection URL');
  }

  return value;
}
