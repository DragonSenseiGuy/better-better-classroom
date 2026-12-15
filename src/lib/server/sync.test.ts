import { test, expect } from 'bun:test';
import { shapeContent } from './sync';
import { summarize } from '#lib/work.ts';

const iso = (n: number) => new Date(n).toISOString();

test('shapeContent falls back to creationTime when updateTime is missing', () => {
	const shaped = shapeContent('c1', {
		courseWork: [
			{
				id: 'w1',
				title: 'Work',
				materials: [],
				state: 'PUBLISHED',
				creationTime: iso(1784283111869)
			}
		],
		materials: [
			{
				id: 'm1',
				title: 'Material',
				materials: [],
				creationTime: iso(1784283111869)
			}
		],
		announcements: [
			{
				id: 'a1',
				text: 'Hello',
				materials: [],
				creationTime: iso(1789395973678)
			}
		],
		submissions: [
			{
				id: 's1',
				courseWorkId: 'w1',
				state: 'TURNED_IN',
				late: false,
				creationTime: iso(1789395973678),
				updateTime: undefined,
				attachments: []
			}
		]
	});
	expect(shaped.announcements[0]?.updatedAt).toBe(1789395973678);
	expect(shaped.courseWork[0]?.updatedAt).toBe(1784283111869);
	expect(shaped.materials[0]?.updatedAt).toBe(1784283111869);
	expect(shaped.submissions[0]?.updatedAt).toBe(1789395973678);
});

test('shapeContent keeps an explicit updateTime when present', () => {
	const shaped = shapeContent('c1', {
		announcements: [
			{
				id: 'a1',
				text: 'Hello',
				materials: [],
				creationTime: iso(1789395973678),
				updateTime: iso(1789500000000)
			}
		]
	});
	expect(shaped.announcements[0]).toMatchObject({
		createdAt: 1789395973678,
		updatedAt: 1789500000000
	});
});

test('a graded submission from the session source stays graded', () => {
	// The session record source reads returned work through the student-keyed
	// query; its assigned grade and the work's points must survive shaping so
	// the grades tab and status badge can use them.
	const shaped = shapeContent('c1', {
		courseWork: [
			{
				id: 'w1',
				title: 'Essay',
				materials: [],
				state: 'PUBLISHED',
				workType: 'ASSIGNMENT',
				maxPoints: 100,
				creationTime: iso(1784283111869)
			}
		],
		submissions: [
			{
				id: 'w1:999',
				courseWorkId: 'w1',
				state: 'RETURNED',
				late: false,
				assignedGrade: 87,
				creationTime: iso(1794586353333),
				attachments: []
			}
		]
	});
	expect(shaped.submissions[0]).toMatchObject({ state: 'RETURNED', assignedGrade: 87 });
	const summary = summarize(shaped.courseWork[0]!, shaped.submissions[0], 'Mathematics');
	expect(summary.assignedGrade).toBe(87);
	expect(summary.maxPoints).toBe(100);
	expect(summary.status).toBe('graded');
});
