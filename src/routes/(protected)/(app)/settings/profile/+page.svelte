<script lang="ts">
	import { untrack } from "svelte";
	import ProfileAvatar from "#lib/components/chrome/profile-avatar.svelte";
	import { Button } from "#lib/components/ui/button/index.js";
	import * as Field from "#lib/components/ui/field/index.js";
	import { Input } from "#lib/components/ui/input/index.js";
	import { Spinner } from "#lib/components/ui/spinner/index.js";
	import { pageTitle } from "#lib/core/title.svelte.js";
	import { m } from "#lib/i18n/index.js";
	import { updateProfile } from "#lib/settings/profile.remote.js";
	import { cn } from "#lib/utils.js";

	pageTitle.set(m.settings_section_profile());

	let { data } = $props();

	const COLORS = [
		"#2563EB",
		"#DC2626",
		"#16A34A",
		"#D97706",
		"#7C3AED",
		"#DB2777",
		"#0891B2",
		"#4B5563",
	];

	// Seeded once from the saved profile; a save reloads the layout's copy,
	// and the form keeps what was typed.
	const saved = untrack(() => data.profile);
	let name = $state(saved.name);
	let color = $state(saved.avatar_color_hex || "#2563EB");
	let avatarId = $state<string | undefined>(saved.avatar_id ?? undefined);
	let avatarUrl = $state(saved.avatar_url ?? "");

	/** A link worth previewing; the server has the final say on what it saves. */
	function previewable(url: string): boolean {
		const value = url.trim();
		return URL.canParse(value) && new URL(value).protocol === "https:";
	}

	// The preview of a link that didn't load as an image: hidden until it changes.
	let failedPreview = $state<string | null>(null);

	// What the avatar will look like once saved: the catalog pick or the link,
	// over the chosen colour.
	const preview = $derived.by(() => {
		const link = avatarUrl.trim();
		const picked = data.avatarCatalog?.find((entry) => entry.id === avatarId);
		return {
			...data.profile,
			name: name.trim() || data.profile.name,
			avatar_color_hex: color,
			avatarImageUrl: link
				? previewable(link) && failedPreview !== link
					? link
					: null
				: (picked?.url ?? data.profile.avatarImageUrl),
		};
	});

	const nameIssue = $derived(updateProfile.fields.name.issues()?.[0]?.message);
	const avatarUrlIssue = $derived(
		avatarUrl.trim()
			? updateProfile.fields.avatarUrl.issues()?.[0]?.message
			: undefined,
	);
</script>

<form {...updateProfile} class="flex flex-col gap-6">
  <div class="flex items-center gap-4">
    <span class="size-20 shrink-0 overflow-hidden rounded-2xl ring-1 ring-white/10">
      <ProfileAvatar profile={preview} class="text-2xl" />
    </span>
    <div class="flex min-w-0 flex-col">
      <p class="truncate text-xl font-medium">{preview.name}</p>
      {#if data.user?.email}
        <p class="truncate text-sm text-muted-foreground">{data.user.email}</p>
      {/if}
    </div>
  </div>

  <Field.FieldGroup>
    <Field.Field data-invalid={nameIssue ? true : undefined}>
      <Field.FieldLabel for="profile-name">{m.social_name()}</Field.FieldLabel>
      <Input
        id="profile-name"
        {...updateProfile.fields.name.as("text", name)}
        oninput={(event) => (name = event.currentTarget.value)}
      />
      {#if nameIssue}<Field.FieldError>{nameIssue}</Field.FieldError>{/if}
    </Field.Field>

    <Field.Field>
      <Field.FieldLabel>{m.profiles_avatar()}</Field.FieldLabel>
      <div class="flex flex-wrap gap-2">
        {#each data.avatarCatalog ?? [] as avatar (avatar.id)}
          <button
            type="button"
            title={avatar.name}
            aria-label={avatar.name}
            aria-pressed={avatarId === avatar.id && !avatarUrl.trim()}
            onclick={() => {
              avatarId = avatar.id;
              avatarUrl = "";
            }}
            class={cn(
              "size-12 overflow-hidden rounded-md ring-offset-2 ring-offset-background",
              avatarId === avatar.id && !avatarUrl.trim() && "ring-2 ring-ring",
            )}
            style={`background-color: ${avatar.bgColor ?? "var(--muted)"}`}
          >
            <img src={avatar.url} alt="" loading="lazy" class="size-full object-cover" />
          </button>
        {/each}
      </div>
      <input {...updateProfile.fields.avatarId.as("hidden", avatarId ?? "")} />
    </Field.Field>

    <Field.Field data-invalid={avatarUrlIssue ? true : undefined}>
      <Field.FieldLabel for="profile-avatar-url">{m.profiles_avatar_url()}</Field.FieldLabel>
      <div class="flex items-center gap-2">
        {#if previewable(avatarUrl) && failedPreview !== avatarUrl.trim()}
          <img
            src={avatarUrl.trim()}
            alt={m.profiles_avatar_url_preview()}
            class="size-12 shrink-0 rounded-md object-cover ring-2 ring-ring ring-offset-2 ring-offset-background"
            style={`background-color: ${color}`}
            onerror={() => (failedPreview = avatarUrl.trim())}
          />
        {/if}
        <Input
          id="profile-avatar-url"
          type="url"
          inputmode="url"
          autocomplete="off"
          placeholder="https://…/avatar.webp"
          aria-invalid={avatarUrlIssue ? true : undefined}
          value={avatarUrl}
          oninput={(event) => (avatarUrl = event.currentTarget.value)}
        />
      </div>
      {#if avatarUrlIssue}<Field.FieldError>{avatarUrlIssue}</Field.FieldError>{/if}
      <input {...updateProfile.fields.avatarUrl.as("hidden", avatarUrl.trim())} />
    </Field.Field>

    <Field.Field>
      <Field.FieldLabel>{m.profiles_colour()}</Field.FieldLabel>
      <div class="flex flex-wrap gap-2">
        {#each COLORS as swatch (swatch)}
          <button
            type="button"
            aria-label={m.profiles_colour_named({ color: swatch })}
            aria-pressed={color === swatch}
            onclick={() => (color = swatch)}
            class={cn(
              "size-8 rounded-full ring-offset-2 ring-offset-background",
              color === swatch && "ring-2 ring-ring",
            )}
            style={`background-color: ${swatch}`}
          ></button>
        {/each}
      </div>
      <input {...updateProfile.fields.colorHex.as("hidden", color)} />
    </Field.Field>
  </Field.FieldGroup>

  <div>
    <Button type="submit" disabled={updateProfile.pending > 0}>
      {#if updateProfile.pending > 0}<Spinner data-icon="inline-start" />{/if}
      {m.common_save()}
    </Button>
  </div>
</form>
