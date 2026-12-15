import test from 'node:test';
import assert from 'node:assert/strict';
import { withExplicitSslMode } from '../src/data/database.js';

test('DATABASE_URL: sslmode=require is spelled out as verify-full, the check pg 8 already does', () => {
  assert.equal(
    withExplicitSslMode('postgresql://user:pw@ep-x-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require'),
    'postgresql://user:pw@ep-x-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=verify-full&channel_binding=require',
  );
  assert.equal(
    withExplicitSslMode('postgres://u@h/db?channel_binding=require&sslmode=prefer'),
    'postgres://u@h/db?channel_binding=require&sslmode=verify-full',
  );
  for (const unchanged of [
    'postgresql://u@localhost:5432/db',
    'postgresql://u@h/db?sslmode=disable',
    'postgresql://u@h/db?sslmode=verify-full',
    'postgresql://u@h/db?sslmode=no-verify',
    'postgresql://u@h/db?uselibpqcompat=true&sslmode=require',
    'postgresql://u@h/db?sslmode=requirex',
  ]) {
    assert.equal(withExplicitSslMode(unchanged), unchanged);
  }
});
