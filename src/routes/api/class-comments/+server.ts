import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { readJson, upstream, workIds } from '#lib/server/http.ts';
import { editComment, listComments, postComment, removeComment } from '#lib/server/sync.ts';

export const GET: RequestHandler = async ({ url }) => {
	const { courseId, workId } = workIds(url);
	return json({ comments: await upstream(() => listComments(courseId, workId)) });
};

export const POST: RequestHandler = async ({ request }) => {
	const body = await readJson<{ courseId: string; workId: string; text: string; parentId: string }>(
		request
	);
	const { courseId, workId } = body;
	if (typeof courseId !== 'string' || typeof workId !== 'string')
		error(400, 'courseId and workId are required');
	const text = typeof body.text === 'string' ? body.text.trim() : '';
	if (!text) error(400, 'text is required');
	if (body.parentId !== undefined && typeof body.parentId !== 'string')
		error(400, 'parentId must be a comment id');
	const parentId = body.parentId || undefined;
	return json({ comment: await upstream(() => postComment(courseId, workId, text, parentId)) });
};

export const PATCH: RequestHandler = async ({ request }) => {
	const body = await readJson<{
		courseId: string;
		workId: string;
		commentId: string;
		text: string;
	}>(request);
	const { courseId, workId, commentId } = body;
	if (typeof courseId !== 'string' || typeof workId !== 'string' || typeof commentId !== 'string')
		error(400, 'courseId, workId and commentId are required');
	const text = typeof body.text === 'string' ? body.text.trim() : '';
	if (!text) error(400, 'text is required');
	return json({ comment: await upstream(() => editComment(courseId, workId, commentId, text)) });
};

export const DELETE: RequestHandler = async ({ request }) => {
	const body = await readJson<{ courseId: string; workId: string; commentId: string }>(request);
	const { courseId, workId, commentId } = body;
	if (typeof courseId !== 'string' || typeof workId !== 'string' || typeof commentId !== 'string')
		error(400, 'courseId, workId and commentId are required');
	await upstream(() => removeComment(courseId, workId, commentId));
	return json({ ok: true });
};
