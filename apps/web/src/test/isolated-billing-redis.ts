import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createClient } from 'redis';
import type { Redis } from '@upstash/redis';

export async function isolatedBillingRedis() {
  const directory = await mkdtemp(path.join(tmpdir(), 'billing-relink-test-'));
  const socket = path.join(directory, 'redis.sock');
  const server = spawn('redis6-server', ['--port', '0', '--unixsocket', socket, '--save', '', '--appendonly', 'no'], { stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('isolated_redis_start_timeout')), 10_000);
    server.once('error', (error) => { clearTimeout(timeout); reject(error); });
    server.once('exit', (code) => { clearTimeout(timeout); reject(new Error(`isolated_redis_exit_${code}`)); });
    server.stdout.on('data', (data: Buffer) => { if (data.toString().includes('ready to accept connections')) { clearTimeout(timeout); resolve(); } });
  });
  const client = createClient({ socket: { path: socket, reconnectStrategy: false } });
  client.on('error', () => undefined);
  await client.connect();
  const decode = (raw: string | null) => {
    if (raw === null) return null;
    try { return JSON.parse(raw) as unknown; } catch { return raw; }
  };
  const encode = (value: unknown) => typeof value === 'string' ? value : JSON.stringify(value);
  const adapter = {
    get: async (key: string) => decode(await client.get(key)),
    set: async (key: string, value: unknown, opts?: { nx?: boolean; ex?: number }) => {
      const args = ['SET', key, encode(value)];
      if (opts?.nx) args.push('NX');
      if (opts?.ex) args.push('EX', String(opts.ex));
      return client.sendCommand(args);
    },
    eval: async (script: string, keys: string[], args: unknown[]) => {
      const result = await client.eval(script, { keys, arguments: args.map(encode) });
      return typeof result === 'string' ? decode(result) : result;
    },
    scan: async (cursor: string, options: { match: string; count: number }) => {
      const result = await client.scan(cursor, { MATCH: options.match, COUNT: options.count });
      return [result.cursor, result.keys];
    },
  };
  return {
    // Test-only transport adapter; the production scripts run unchanged on real isolated Redis.
    redis: adapter as unknown as Redis,
    raw: client,
    async close() { await client.quit(); server.kill('SIGTERM'); await new Promise<void>((resolve) => server.once('exit', () => resolve())); await rm(directory, { recursive: true, force: true }); },
  };
}
