import {
  databaseConnectionString,
  databasePoolMax,
} from './database.config.js';

describe('database configuration', () => {
  it('defaults to a bounded pool and accepts explicit positive limits', () => {
    expect(databasePoolMax(undefined)).toBe(5);
    expect(databasePoolMax('1')).toBe(1);
    expect(databasePoolMax('10')).toBe(10);
  });

  it.each(['', '0', '-1', '1.5', 'NaN', 'Infinity', '9007199254740992'])(
    'rejects invalid pool size %j',
    (value) => {
      expect(() => databasePoolMax(value)).toThrow('DATABASE_POOL_MAX');
    },
  );

  it.each([undefined, '', '   ', 'https://localhost/db', 'postgresql://'])(
    'rejects missing or non-PostgreSQL connection strings',
    (value) => {
      expect(() => databaseConnectionString(value)).toThrow('DATABASE_URL');
    },
  );

  it('accepts PostgreSQL URLs without printing credentials in errors', () => {
    const valid = 'postgresql://user:password@localhost:5432/meetflow';
    expect(databaseConnectionString(valid)).toBe(valid);
    expect(databaseConnectionString('postgres://localhost/meetflow')).toBe(
      'postgres://localhost/meetflow',
    );
    expect(() => databaseConnectionString('secret-password')).toThrow(
      /^DATABASE_URL must be a valid PostgreSQL connection URL$/,
    );
  });
});
