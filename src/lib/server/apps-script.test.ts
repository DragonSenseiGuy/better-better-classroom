import { afterEach, test, expect } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fetchAppsScript } from './apps-script';
import { configure } from './config';
import { configureSecrets } from './secrets';
import { saveConnection } from './store';
import { runAs } from './tenant';

configureSecrets('test-secret-that-is-long-enough-to-seal');
configure({ databasePath: join(mkdtempSync(join(tmpdir(), 'classroom-')), 'classroom.sqlite') });
const USER = 'apps-script-test';
runAs(USER, () =>
	saveConnection({ url: 'https://script.google.com/macros/s/deployment/exec', key: 'k' })
);
const as = <T>(fn: () => Promise<T>) => runAs(USER, fn);

const realFetch = globalThis.fetch;
const servers: ReturnType<typeof Bun.serve>[] = [];
afterEach(() => {
	globalThis.fetch = realFetch;
	for (const server of servers.splice(0)) server.stop(true);
});

/** Answers every request with `body`, standing in for the deployment. */
const reply = (body: string, status = 200) => {
	const server = Bun.serve({ port: 0, fetch: () => new Response(body, { status }) });
	servers.push(server);
	const base = `http://localhost:${server.port}/`;
	globalThis.fetch = Object.assign(
		(input: URL | RequestInfo) => {
			const url = new URL(
				typeof input === 'string' ? input : input instanceof URL ? input : input.url
			);
			return Promise.resolve(server.fetch(new Request(base + url.search)));
		},
		{ preconnect: realFetch.preconnect }
	);
};

test('a submission echo is data, not an error', async () => {
	reply(JSON.stringify({ submission: { id: 's1', state: 'TURNED_IN' } }));
	const body = await as(() =>
		fetchAppsScript<{ submission: { state: string } }>({ action: 'turnIn' })
	);
	expect(body.submission.state).toBe('TURNED_IN');
});

test('a script error string is raised', async () => {
	reply(JSON.stringify({ error: 'unauthorized' }), 401);
	await expect(as(() => fetchAppsScript({ action: 'turnIn' }))).rejects.toThrow(
		'Apps Script error: unauthorized'
	);
});

test('an HTML page becomes a readable message, not raw markup', async () => {
	reply('<!DOCTYPE html><html><body><h1>Unable to open file</h1></body></html>', 404);
	await expect(as(() => fetchAppsScript({}))).rejects.toThrow(
		'Google could not find that deployment. Paste the URL from Deploy → Manage deployments.'
	);
});
