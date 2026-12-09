<script lang="ts">
	import { cn } from "#lib/utils.js";

	// The player's wait indicator: a plain spinning ring in the accent colour,
	// over the title art while a stream loads and over the frozen frame while
	// it buffers. The label is for screen readers only.
	let { label, class: className }: { label: string; class?: string } = $props();
</script>

<div role="status" class={cn("size-14 lg:size-16", className)}>
  <svg
    viewBox="0 0 50 50"
    aria-hidden="true"
    class="size-full animate-spin text-primary drop-shadow-[0_1px_6px_rgb(0_0_0/0.5)] animation-duration-[900ms]"
  >
    <circle
      cx="25"
      cy="25"
      r="21"
      fill="none"
      stroke="currentColor"
      stroke-width="4"
      class="opacity-20"
    />
    <circle
      cx="25"
      cy="25"
      r="21"
      fill="none"
      stroke="currentColor"
      stroke-width="4"
      stroke-linecap="round"
      stroke-dasharray="99 132"
    />
  </svg>
  <span class="sr-only">{label}</span>
</div>
