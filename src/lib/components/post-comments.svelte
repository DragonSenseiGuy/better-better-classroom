<script lang="ts">
	import { useLiveQuery } from '@tanstack/svelte-db';
	import { classComments as classCommentsApi, errorMessage } from '#lib/api.ts';
	import { commentsForPost } from '#lib/db/queries.ts';
	import { notify } from '#lib/toast.ts';
	import { formatRelative } from '#lib/format.ts';
	import { Button } from '#lib/components/ui/button/index.js';
	import RichText from '#lib/components/rich-text.svelte';
	import type { StoredComment } from '#lib/shared/types.ts';
	import LoaderIcon from '@lucide/svelte/icons/loader-circle';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import ReplyIcon from '@lucide/svelte/icons/reply';

	let {
		courseId,
		workId,
		title,
		collapsible = false
	}: { courseId: string; workId: string; title?: string; collapsible?: boolean } = $props();

	const ref = $derived({ courseId, workId });
	const query = useLiveQuery({ query: (q) => commentsForPost(q, courseId, workId) });
	const roots = $derived(query.data.filter((c) => !c.parentId));
	const replies = (id: string) => query.data.filter((c) => c.parentId === id);

	// Comments are cached, not synced: load the thread once per post and let
	// the collection keep every open tab in step after that.
	let loaded = $state<string | null>(null);
	let loadError = $state<string | null>(null);
	let loading = $state(false);

	async function load() {
		const key = `${courseId}/${workId}`;
		loaded = key;
		loading = true;
		loadError = null;
		try {
			await classCommentsApi.list(ref);
		} catch (err) {
			loadError = errorMessage(err);
		} finally {
			loading = false;
		}
	}

	// A stream renders many posts; each thread costs a Classroom call, so
	// there it stays collapsed until opened. A details page has one thread
	// and loads it right away.
	// A details page shows its single thread immediately; a stream post keeps
	// it collapsed until the reader opens it.
	let opened = $state(false);
	const expanded = $derived(opened || !collapsible);
	$effect(() => {
		if (expanded && loaded !== `${courseId}/${workId}`) void load();
	});

	let draft = $state('');
	let posting = $state(false);
	let replyingTo = $state<string | null>(null);
	let replyDraft = $state('');
	let removing = $state<string | null>(null);
	let editing = $state<string | null>(null);
	let editDraft = $state('');
	let saving = $state(false);

	async function post(text: string, parentId?: string) {
		const body = text.trim();
		if (!body || posting) return;
		posting = true;
		try {
			await classCommentsApi.post(ref, body, parentId);
			if (parentId) {
				replyingTo = null;
				replyDraft = '';
			} else draft = '';
		} catch (err) {
			notify('rose', parentId ? 'Could not reply' : 'Could not post comment', {
				description: errorMessage(err),
				duration: 10000
			});
		} finally {
			posting = false;
		}
	}

	async function remove(id: string) {
		removing = id;
		try {
			await classCommentsApi.remove(ref, id);
		} catch (err) {
			notify('rose', 'Could not delete comment', { description: errorMessage(err) });
		} finally {
			removing = null;
		}
	}

	function startReply(id: string) {
		replyingTo = replyingTo === id ? null : id;
		replyDraft = '';
	}

	function startEdit(comment: StoredComment) {
		editing = comment.id;
		editDraft = comment.text;
	}

	async function saveEdit(id: string) {
		const text = editDraft.trim();
		if (!text || saving) return;
		saving = true;
		try {
			await classCommentsApi.edit(ref, id, text);
			editing = null;
		} catch (err) {
			notify('rose', 'Could not save the comment', {
				description: errorMessage(err),
				duration: 10000
			});
		} finally {
			saving = false;
		}
	}

	const authorName = (c: StoredComment, fallback: string) =>
		c.mine ? 'You' : (c.author?.name ?? fallback);
</script>

{#snippet commentBody(c: StoredComment, depth: number)}
	<li class="group text-sm">
		<div class="flex items-baseline justify-between gap-2">
			<span class="font-medium">{authorName(c, depth ? 'Classmate' : 'Teacher')}</span>
			<span class="flex items-center gap-2 text-xs text-muted-foreground">
				{#if c.createdAt}{formatRelative(c.createdAt)}{/if}
				{#if c.mine}
					<button
						type="button"
						class="rounded p-0.5 opacity-0 transition-opacity group-hover:opacity-100 hover:text-foreground focus-visible:opacity-100"
						aria-label="Edit comment"
						onclick={() => startEdit(c)}
					>
						<PencilIcon class="size-3.5" />
					</button>
					<button
						type="button"
						class="rounded p-0.5 opacity-0 transition-opacity group-hover:opacity-100 hover:text-destructive focus-visible:opacity-100"
						aria-label="Delete comment"
						disabled={removing === c.id}
						onclick={() => remove(c.id)}
					>
						<Trash2Icon class="size-3.5" />
					</button>
				{/if}
				<button
					type="button"
					class="rounded p-0.5 opacity-0 transition-opacity group-hover:opacity-100 hover:text-foreground focus-visible:opacity-100"
					aria-label="Reply to comment"
					onclick={() => startReply(c.id)}
				>
					<ReplyIcon class="size-3.5" />
				</button>
			</span>
		</div>
		{#if editing === c.id}
			<form
				class="mt-2 flex flex-col gap-2"
				onsubmit={(e) => {
					e.preventDefault();
					void saveEdit(c.id);
				}}
			>
				<textarea
					bind:value={editDraft}
					rows="2"
					aria-label="Edit comment"
					class="w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
				></textarea>
				<div class="flex justify-end gap-2">
					<Button type="button" size="sm" variant="ghost" onclick={() => (editing = null)}>
						Cancel
					</Button>
					<Button type="submit" size="sm" disabled={saving || !editDraft.trim()}>
						{#if saving}<LoaderIcon data-icon="inline-start" class="animate-spin" />{/if}
						Save
					</Button>
				</div>
			</form>
		{:else}
			<RichText text={c.text} html={c.html} class="mt-0.5 text-pretty break-words" />
		{/if}
		{#if replyingTo === c.id}
			<form
				class="mt-2 flex flex-col gap-2"
				onsubmit={(e) => {
					e.preventDefault();
					void post(replyDraft, c.id);
				}}
			>
				<textarea
					bind:value={replyDraft}
					rows="2"
					placeholder={`Reply to ${authorName(c, 'this comment')}…`}
					class="w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
				></textarea>
				<div class="flex justify-end gap-2">
					<Button type="button" size="sm" variant="ghost" onclick={() => (replyingTo = null)}>
						Cancel
					</Button>
					<Button type="submit" size="sm" disabled={posting || !replyDraft.trim()}>
						{#if posting}<LoaderIcon data-icon="inline-start" class="animate-spin" />{/if}
						Reply
					</Button>
				</div>
			</form>
		{/if}
	</li>
{/snippet}

<section class="mt-3">
	{#if !expanded}
		<button
			type="button"
			class="text-sm text-muted-foreground hover:text-foreground"
			onclick={() => (opened = true)}
		>
			{#if query.data.length}
				{query.data.length}
				{query.data.length === 1 ? 'comment' : 'comments'}
			{:else}
				Add a comment
			{/if}
		</button>
	{:else}
		{#if title}
			<h2 class="text-base font-semibold tracking-tight">{title}</h2>
		{/if}
		{#if loadError}
			<p class="text-sm text-muted-foreground">
				{loadError}
				<button type="button" class="ml-1 underline hover:text-foreground" onclick={load}>
					Retry
				</button>
			</p>
		{:else if loading && query.data.length === 0}
			<p class="text-sm text-muted-foreground">Loading comments…</p>
		{:else if query.data.length === 0}
			<p class="text-sm text-muted-foreground">No comments yet.</p>
		{:else}
			<ul role="list" class="space-y-3">
				{#each roots as c (c.id)}
					{@render commentBody(c, 0)}
					{#if replies(c.id).length}
						<ul role="list" class="mt-2 space-y-3 border-l pl-4">
							{#each replies(c.id) as reply (reply.id)}
								{@render commentBody(reply, 1)}
							{/each}
						</ul>
					{/if}
				{/each}
			</ul>
		{/if}
		{#if !loadError}
			<form
				class="mt-3 flex flex-col gap-2"
				onsubmit={(e) => {
					e.preventDefault();
					void post(draft);
				}}
			>
				<textarea
					bind:value={draft}
					rows="2"
					placeholder="Add a class comment…"
					class="w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
				></textarea>
				<div class="flex justify-end">
					<Button type="submit" size="sm" disabled={posting || !draft.trim()}>
						{#if posting}<LoaderIcon data-icon="inline-start" class="animate-spin" />{/if}
						Post
					</Button>
				</div>
			</form>
		{/if}
	{/if}
</section>
