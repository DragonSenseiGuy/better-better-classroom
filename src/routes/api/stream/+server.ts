import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { readJson, upstream } from '#lib/server/http.ts';
import { postStream } from '#lib/server/sync.ts';

export const POST: RequestHandler = async ({ request }) => {
	const body = await readJson<{ courseId: string; text: string }>(request);
	const { courseId } = body;
	if (typeof courseId !== 'string') error(400, 'courseId is required');
	const text = typeof body.text === 'string' ? body.text.trim() : '';
	if (!text) error(400, 'text is required');
	if (text.length > 30_000) error(400, 'text is too long');
	return json({ post: await upstream(() => postStream(courseId, text)) });
};
