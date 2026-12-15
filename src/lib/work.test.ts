import { test, expect } from 'bun:test';
import { gradeTotals } from './work';

test('gradeTotals adds only graded work that has points', () => {
	expect(
		gradeTotals([
			{ assignedGrade: 87, maxPoints: 100 },
			{ assignedGrade: 14.5, maxPoints: 20 },
			// Returned without a grade, and work that is not worth points,
			// both stay out of the total.
			{ assignedGrade: undefined, maxPoints: 50 },
			{ assignedGrade: 10, maxPoints: undefined }
		])
	).toEqual({ earned: 101.5, possible: 120, percent: 85 });
});

test('gradeTotals has no percentage until something is graded', () => {
	expect(gradeTotals([])).toEqual({ earned: 0, possible: 0, percent: null });
	expect(gradeTotals([{ assignedGrade: undefined, maxPoints: 100 }])).toEqual({
		earned: 0,
		possible: 0,
		percent: null
	});
});

test('gradeTotals rounds to a whole percent', () => {
	expect(gradeTotals([{ assignedGrade: 2, maxPoints: 3 }]).percent).toBe(67);
	expect(gradeTotals([{ assignedGrade: 1, maxPoints: 3 }]).percent).toBe(33);
});
