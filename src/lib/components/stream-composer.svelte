<script lang="ts">
	import { errorMessage, postToStream } from '#lib/api.ts';
	import { notify } from '#lib/toast.ts';
	import { Button } from '#lib/components/ui/button/index.js';
	import LoaderIcon from '@lucide/svelte/icons/loader-circle';

	let { courseId, canPost }: { courseId: string; canPost: boolean } = $props();

	let draft = $state('');
	let posting = $state(false);

	async function submit() {
		const text = draft.trim();
		if (!text || posting) return;
		posting = true;
		try {
			await postToStream(courseId, text);
			draft = '';
		} catch (err) {
			notify('rose', 'Could not post to the stream', {
				description: errorMessage(err),
				duration: 10000
			});
		} finally {
			posting = false;
		}
	}
</script>

{#if canPost}
	<form
		class="mb-2 flex flex-col gap-2 rounded-lg border bg-card px-3 py-3"
		onsubmit={(e) => {
			e.preventDefault();
			void submit();
		}}
	>
		<label class="sr-only" for="stream-draft">Share something with your class</label>
		<textarea
			id="stream-draft"
			bind:value={draft}
			rows="2"
			placeholder="Share something with your class…"
			class="w-full resize-y rounded-md bg-transparent px-1 py-1 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
		></textarea>
		<div class="flex items-center justify-end">
			<Button type="submit" size="sm" disabled={posting || !draft.trim()}>
				{#if posting}<LoaderIcon data-icon="inline-start" class="animate-spin" />{/if}
				Post
			</Button>
		</div>
	</form>
{:else}
	<p class="mb-2 rounded-lg border border-dashed px-3 py-2 text-sm text-muted-foreground">
		Posting to the stream needs the Apps Script connection. Commenting works with either connection.
	</p>
{/if}
