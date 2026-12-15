import { and, eq, type InitialQueryBuilder } from '@tanstack/svelte-db';
import {
	announcements,
	comments,
	courses,
	courseWork,
	dismissals,
	materials,
	submissions,
	topics
} from './collections';

export const workWithContext = (q: InitialQueryBuilder) =>
	q
		.from({ w: courseWork })
		.innerJoin({ c: courses }, ({ w, c }) => eq(w.courseId, c.id))
		.where(({ c }) => and(eq(c.hidden, false), eq(c.archived, false)))
		.leftJoin({ s: submissions }, ({ w, s }) => eq(w.id, s.courseWorkId));

export const workInCourse = (q: InitialQueryBuilder, courseId: string | undefined) =>
	q
		.from({ w: courseWork })
		.where(({ w }) => eq(w.courseId, courseId))
		.leftJoin({ s: submissions }, ({ w, s }) => eq(w.id, s.courseWorkId));

export const inboxAnnouncements = (q: InitialQueryBuilder) =>
	q
		.from({ a: announcements })
		.innerJoin({ c: courses }, ({ a, c }) => eq(a.courseId, c.id))
		.where(({ c }) => and(eq(c.hidden, false), eq(c.archived, false)));

export const inboxMaterials = (q: InitialQueryBuilder) =>
	q
		.from({ m: materials })
		.innerJoin({ c: courses }, ({ m, c }) => eq(m.courseId, c.id))
		.where(({ c }) => and(eq(c.hidden, false), eq(c.archived, false)));

export const allDismissals = (q: InitialQueryBuilder) => q.from({ d: dismissals });

/** Every cached comment on one post, oldest first. */
export const commentsForPost = (q: InitialQueryBuilder, courseId: string, workId: string) =>
	q
		.from({ c: comments })
		.where(({ c }) => and(eq(c.courseId, courseId), eq(c.workId, workId)))
		.orderBy(({ c }) => c.updatedAt, 'asc');

export const inboxKey = (kind: 'announcement' | 'material', id: string) => `${kind}:${id}`;

export const topicById = (q: InitialQueryBuilder, id: string | undefined) =>
	q
		.from({ t: topics })
		.where(({ t }) => eq(t.id, id ?? ''))
		.findOne();
