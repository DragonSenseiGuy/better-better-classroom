<script lang="ts">
	import { page } from '$app/state';
	import { useLiveQuery, eq } from '@tanstack/svelte-db';
	import { courses, courseWork, submissions } from '#lib/db/collections.ts';
	import { postAttachments } from '#lib/api.ts';
	import { hasRealMaterials } from '#lib/shared/attachments.ts';
	import type { Attachment } from '#lib/shared/types.ts';
	import { topicById } from '#lib/db/queries.ts';
	import { gradePercent, statusLabel, summarize } from '#lib/work.ts';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Progress } from '#lib/components/ui/progress/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import StatusBadge from '#lib/components/status-badge.svelte';
	import Attachments from '#lib/components/attachments.svelte';
	import PostComments from '#lib/components/post-comments.svelte';
	import RichText from '#lib/components/rich-text.svelte';
	import { formatDateLong, formatDateTime, formatDue, formatRelative } from '#lib/format.ts';
	import { displayName } from '#lib/course.ts';
	import CourseDot from '#lib/components/course-dot.svelte';
	import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
	import FactsGrid from './facts-grid.svelte';
	import SubmissionFiles from './submission-files.svelte';
	import SubmissionActions from './submission-actions.svelte';
	import PrivateComments from './private-comments.svelte';

	const row = useLiveQuery({
		query: (q) =>
			q
				.from({ w: courseWork })
				.where(({ w }) => eq(w.id, page.params.workId))
				.innerJoin({ c: courses }, ({ w, c }) => eq(w.courseId, c.id))
				.leftJoin({ s: submissions }, ({ w, s }) => eq(w.id, s.courseWorkId))
				.findOne()
	});
	const topicQuery = useLiveQuery({ query: (q) => topicById(q, row.data?.w.topicId) });

	const w = $derived(
		row.data ? summarize(row.data.w, row.data.s ?? undefined, displayName(row.data.c)) : null
	);
	const sub = $derived(row.data?.s ?? null);
	// applyCourses always persists a teachers array, so direct access is safe.
	const teacherName = $derived(row.data?.c.teachers[0]?.name);
	const privatePlaceholder = $derived(
		teacherName ? `Add comment to ${teacherName}…` : 'Add a private comment for your teacher…'
	);
	// Session-only sync maps due dates, points, submission states, grades and
	// topic names; per-item attachment URLs are backfilled by the sync walk,
	// and this page fetches them itself for posts not yet reached.
	const limited = $derived(page.data.snapshot.source !== 'apps-script');
	// Material attachments live in a separate details RPC the stream does not
	// carry, so in session mode we fetch them for this post on open. Apps
	// Script snapshots already include them.
	let extraMaterials = $state<Attachment[] | null>(null);
	let extraMaterialsFor = $state<string | null>(null);
	$effect(() => {
		const current = w;
		if (
			!limited ||
			!current ||
			// A coursework row's only material may be the auto-created Drive
			// folder the stream carries; that is not a reason to skip the
			// details fetch — its real attachments load only here.
			hasRealMaterials(current.materials) ||
			!current.courseId ||
			extraMaterialsFor === current.id
		)
			return;
		extraMaterialsFor = current.id;
		postAttachments({ courseId: current.courseId, workId: current.id })
			.then((found) => {
				if (extraMaterialsFor === current.id) extraMaterials = found;
			})
			.catch(() => {
				// Details RPC unavailable for this post; leave the section as-is.
			});
	});
	const attachmentItems = $derived<Attachment[]>([
		...(w?.materials ?? []),
		...(extraMaterials ?? [])
	]);
	const dueText = $derived(
		!w || w.dueAt === undefined
			? 'No due date'
			: w.hasDueTime
				? formatDateTime(w.dueAt)
				: formatDateLong(w.dueAt, true)
	);
	const facts = $derived(
		w
			? [
					{
						label: 'Due',
						value: dueText,
						hint: w.dueAt !== undefined ? formatDue(w.dueAt, w.hasDueTime) : undefined
					},
					{
						label: 'Points',
						value: w.maxPoints ? String(w.maxPoints) : 'Ungraded'
					},
					{ label: 'Topic', value: topicQuery.data?.name ?? '–' },
					{ label: 'Posted', value: formatRelative(w.createdAt) }
				]
			: []
	);
</script>

{#if w}
	<div class="flex flex-wrap items-start justify-between gap-4">
		<div class="min-w-0">
			<a
				href={`/courses/${w.courseId}`}
				class="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
			>
				<CourseDot id={w.courseId} />{w.courseName}
			</a>
			<h1 class="mt-1 text-2xl font-semibold tracking-tight text-balance">{w.title}</h1>
			<div class="mt-2 flex items-center gap-2">
				<StatusBadge work={w} />
			</div>
		</div>
		{#if w.alternateLink}
			<Button href={w.alternateLink} target="_blank" rel="noreferrer"
				>Open in Classroom <ExternalLinkIcon data-icon="inline-end" /></Button
			>
		{/if}
	</div>

	<FactsGrid {facts} />

	{#if limited}
		<div
			class="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-dashed px-3 py-2 text-sm text-muted-foreground"
		>
			<span
				>Session mode: grades, topics and to-do states sync; per-item attachments load when you open
				an item. Connect the Apps Script source for the full picture.</span
			>
			<Button variant="outline" size="sm" href="/setup">Connect Apps Script</Button>
		</div>
	{/if}

	<div class="mt-8 grid gap-10 lg:grid-cols-[3fr_2fr]">
		<div>
			{#if w.description}
				<h2 class="text-base font-semibold tracking-tight">Instructions</h2>
				<RichText
					text={w.description}
					html={w.html}
					class="mt-2 max-w-[70ch] text-sm text-pretty break-words"
				/>
			{:else}
				<p class="text-sm text-muted-foreground">No instructions were given.</p>
			{/if}
			{#if attachmentItems.length}
				<!-- attachmentItems merges the row's materials with the details
					fetch, so a post whose only stored material is the Drive
					folder still gains its real attachments here. -->
				<h2 class="mt-8 text-base font-semibold tracking-tight">Attachments</h2>
				<div class="mt-2 max-w-lg"><Attachments items={attachmentItems} /></div>
			{:else if limited && (extraMaterials === null || extraMaterials.length > 0)}
				<!-- Post attachments are not in the session-mode stream; fetch on open. -->
				{#if extraMaterials === null}
					<h2 class="mt-8 text-base font-semibold tracking-tight">Attachments</h2>
				{/if}
			{/if}
		</div>
		<aside>
			<div class="flex items-baseline justify-between gap-2">
				<h2 class="text-base font-semibold tracking-tight">Your work</h2>
				<span class="text-sm text-muted-foreground">{statusLabel[w.status]}</span>
			</div>
			{#if sub}
				<p class="mt-1 text-sm text-muted-foreground">
					{#if sub.late}late ·
					{/if}updated {formatRelative(sub.updatedAt)}
				</p>
				{#if w.assignedGrade !== undefined || w.draftGrade !== undefined}
					<div class="mt-4">
						<div class="flex items-baseline justify-between text-sm">
							<span class="text-muted-foreground"
								>{w.assignedGrade !== undefined ? 'Grade' : 'Draft grade'}</span
							>
							<span class="font-medium tabular-nums"
								>{w.assignedGrade ?? w.draftGrade}{#if w.maxPoints}<span
										class="text-muted-foreground">/{w.maxPoints}</span
									>{/if}</span
							>
						</div>
						{#if w.assignedGrade !== undefined && w.maxPoints}
							<Progress value={gradePercent(w) ?? 0} class="mt-2" />
						{/if}
					</div>
				{/if}
			{:else}
				<p class="mt-1 text-sm text-muted-foreground">
					No submission record yet. Files and comments below load live from Classroom when a session
					is connected.
				</p>
			{/if}
			<Separator class="my-4" />
			<SubmissionFiles work={w} fallback={sub?.attachments ?? []} />
			{#if sub}
				<SubmissionActions work={w} submission={sub} />
			{/if}
			<Separator class="my-6" />
			<PrivateComments work={w} {teacherName} />
			<PostComments courseId={w.courseId} workId={w.id} title="Class comments" />
		</aside>
	</div>
{/if}
