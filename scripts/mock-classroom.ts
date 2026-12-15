import { readEnv } from '../src/lib/server/read-env';
import { courseContent, overview } from './fixtures';

const port = Number(process.argv[2] ?? 8787);
const key = readEnv().APPS_SCRIPT_KEY ?? 'mock';
let round = 0;
const roundsPerCourse = new Map<string, number>();

// Comments and stream posts live in memory: enough to exercise the write
// paths and the SSE broadcast without a real Classroom account.
type MockComment = {
	id: string;
	authorId: string;
	author: { name: string };
	text: string;
	html: string;
	createdAt: number;
	parentId?: string;
};
const comments = new Map<string, MockComment[]>();
let postSeq = 0;

const commentKey = (course: string, work: string) => `${course}/${work}`;
const escapeHtml = (s: string) =>
	s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

Bun.serve({
	port,
	fetch(req) {
		const url = new URL(req.url);
		if (url.searchParams.get('key') !== key)
			return Response.json({ error: 'unauthorized' }, { status: 401 });
		const p = url.searchParams;
		const course = p.get('course');
		const work = p.get('work');

		if (p.get('post')) {
			const now = new Date().toISOString();
			const id = `post-${++postSeq}`;
			console.log(`stream post in ${course}: ${p.get('text')}`);
			return Response.json({
				announcement: {
					id,
					text: p.get('text') ?? '',
					materials: [],
					alternateLink: `https://classroom.google.com/c/${course}/p/${id}`,
					creationTime: now,
					updateTime: now,
					creatorUserId: 'me'
				}
			});
		}

		if (p.get('comments') && course && work) {
			const list = comments.get(commentKey(course, work)) ?? [];
			return Response.json({ comments: list });
		}

		if (p.get('comment') && course && work) {
			const key = commentKey(course, work);
			const list = comments.get(key) ?? [];
			if (p.get('comment') === 'edit') {
				const text = p.get('text') ?? '';
				const updated = list.map((c) =>
					c.id === p.get('commentId') ? { ...c, text, html: `<div>${escapeHtml(text)}</div>` } : c
				);
				comments.set(key, updated);
				return Response.json({ comment: updated.find((c) => c.id === p.get('commentId')) });
			}
			if (p.get('comment') === 'delete') {
				comments.set(
					key,
					list.filter((c) => c.id !== p.get('commentId'))
				);
				return Response.json({ comment: null });
			}
			const text = p.get('text') ?? '';
			const created: MockComment = {
				id: `comment-${list.length + 1}-${Date.now()}`,
				authorId: p.get('student') ?? 'me',
				author: { name: 'Mahad' },
				text,
				html: `<div>${escapeHtml(text)}</div>`,
				createdAt: Date.now(),
				...(p.get('parent') ? { parentId: p.get('parent')! } : {})
			};
			comments.set(key, [...list, created]);
			console.log(`comment in ${course}/${work}: ${text}`);
			return Response.json({ comment: created });
		}

		if (!course) {
			round++;
			console.log(`overview request (round ${round})`);
			return Response.json(overview());
		}
		const n = (roundsPerCourse.get(course) ?? 0) + 1;
		roundsPerCourse.set(course, n);
		return Response.json(courseContent(course, 25, 8, course === 'c1' ? n - 1 : 0));
	}
});
console.log(
	`Mock Apps Script on http://localhost:${port}/?key=${key}  (each sync adds one announcement to course c1)`
);
