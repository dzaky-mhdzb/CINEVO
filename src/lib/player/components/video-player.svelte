<script lang="ts">
	import ArrowLeftIcon from "@lucide/svelte/icons/arrow-left";
	import Maximize2Icon from "@lucide/svelte/icons/maximize-2";
	import { tick, untrack } from "svelte";
	import { toast } from "svelte-sonner";
	import { keepAndroidAwake } from "#lib/core/android-app.js";
	import { m } from "#lib/i18n/index.js";
	import {
		type Chapter,
		rangeReader,
		readChapters,
		segmentChapters,
	} from "#lib/player/chapters.js";
	import {
		onPlayerLog,
		playerDebugEnabled,
		playerLog,
	} from "#lib/player/debug-log.js";
	import { directSource } from "#lib/player/direct-source.js";
	import { fileTextTracks } from "#lib/player/file-subtitles.js";
	import { handlePlayerKey } from "#lib/player/keymap.js";
	import type { MkvTextTrack } from "#lib/player/mkv-text.js";
	import { stepRate } from "#lib/player/rates.js";
	import { createPlayerBroadcastSync } from "#lib/player/state/broadcast.svelte.js";
	import { createPlayerController } from "#lib/player/state/controller.svelte.js";
	import { createPlaybackDiagnostics } from "#lib/player/state/diagnostics.svelte.js";
	import { createInfoOverlayController } from "#lib/player/state/info-overlay.svelte.js";
	import { createMediaSession } from "#lib/player/state/media-session.svelte.js";
	import { createPlaybackMilestones } from "#lib/player/state/milestones.svelte.js";
	import { createMobilePlayback } from "#lib/player/state/mobile.svelte.js";
	import { createPanelToggles } from "#lib/player/state/panel-toggles.svelte.js";
	import { createRemotePlayback } from "#lib/player/state/remote-playback.svelte.js";
	import { createSubtitleController } from "#lib/player/state/subtitle-controller.svelte.js";
	import { createTouchGestures } from "#lib/player/state/touch-gestures.svelte.js";
	import { createVolumeBoost } from "#lib/player/state/volume-boost.svelte.js";
	import { delayLabel } from "#lib/player/subtitles.js";
	import type { TransmuxReason } from "#lib/player/transmux-session.js";
	import type { VideoPlayerProps } from "#lib/player/types.js";
	import { theme } from "#lib/settings/theme.svelte.js";
	import { subtitleFontSize } from "#lib/settings/ui-settings.js";
	import { tvMode } from "#lib/tv/tv-mode.svelte.js";
	import { cn } from "#lib/utils.js";
	import GestureFeedback from "./gesture-feedback.svelte";
	import PlayerOverlays from "./overlays.svelte";
	import ShortcutsDialog from "./shortcuts-dialog.svelte";
	import SubtitlePanel from "./subtitle-panel.svelte";
	import TransportControls from "./transport-controls.svelte";

	let {
		src,
		poster = null,
		posterImage = null,
		logo = null,
		title,
		subheading = null,
		startTime = 0,
		subtitles = [],
		fill = false,
		certification = null,
		genres = [],
		info = null,
		detailHref = "",
		touchGestures = true,
		subtitleSize = "medium",
		subtitleColor = "#ffffff",
		subtitleBackground = true,
		subtitleOutline = false,
		preferredLanguage = "",
		audioLanguages = [],
		initialAudioTrack = null,
		initialBoost = 1,
		initialSubtitleOffset = 0,
		onPlaybackSettings,
		audioRisky = false,
		videoRisky = false,
		externalUrl = null,
		introStart = null,
		introEnd = null,
		outroStart = null,
		minimized = false,
		onRestore,
		drawerOpen = false,
		onProgress,
		onEnded,
		onUnplayable,
		onOutro,
		onBack,
		onSources,
		onParty,
		partyActive = false,
		onVideo,
		onSubtitleAppearance,
		onEpisodes,
		onNext,
	}: VideoPlayerProps = $props();

	let container = $state<HTMLDivElement | null>(null);
	let video = $state<HTMLVideoElement | null>(null);
	$effect(() => {
		onVideo?.(video);
	});

	let fatalError = $state<string | null>(null);

	// Fullscreening the player's own div drops every overlay mounted outside
	// it (sources / episodes drawers, up-next, end panel, portalled menus)
	// out of the top layer, leaving them unpainted and unclickable. When the
	// player already owns the viewport, fullscreen the document instead :
	// looks identical, and keeps those overlays inside the fullscreen subtree.
	const fullscreenTarget = () => (fill ? document.documentElement : container);

	const player = createPlayerController({
		fullscreenTarget,
		video: () => video,
		src: () => src,
		startTime: () => startTime,
		panelOpen: () => panels.panelOpen,
		tryRemux: () => fixSource("container"),
		onFatal: (message) => {
			fatalError = message;
			onUnplayable?.(transport.currentTime || startTime);
		},
		onEnded: () => onEnded?.(),
	});
	// `player.state` is the shared reactive transport object : read/write it
	// directly (it's what `<video bind:paused>` etc. below are bound to).
	const transport = player.state;

	// Phones: fullscreen + landscape on start, no pause-triggered info sheet,
	// and a tap on the picture shows / hides the controls instead of pausing.
	const mobile = createMobilePlayback({
		fullscreenTarget,
		minimized: () => minimized,
	});

	// Multi-tab coherence: starting playback here pauses this video in every
	// other open tab.
	createPlayerBroadcastSync({
		video: () => video,
		paused: () => transport.paused,
	});

	const infoOverlay = createInfoOverlayController({
		hasInfo: () => Boolean(info),
		minimized: () => minimized,
		fatalError: () => Boolean(fatalError),
		ended: () => transport.ended,
		loading: () => transport.loading,
		paused: () => transport.paused,
		currentTime: () => transport.currentTime,
		blocked: () => drawerOpen,
		autoOpen: () => !mobile.touch,
		onOpen: () => {
			transport.controlsVisible = true;
		},
	});

	// The info / subtitles / settings side panels : mutually exclusive, and any
	// one open keeps the transport controls (and the Back button) up.
	const panels = createPanelToggles({ infoOverlay });

	const milestones = createPlaybackMilestones({
		transport,
		skipTo: (time) => {
			if (video) {
				video.currentTime = time;
				void video.play();
			}
		},
		minimized: () => minimized,
		fatalError: () => Boolean(fatalError),
		introStart: () => introStart,
		introEnd: () => introEnd,
		outroStart: () => outroStart,
		autoSkip: () => theme.current.autoSkipSegments,
		onOutro: () => onOutro?.(),
	});

	// New source: clear everything scoped to the previous stream.
	function resetForNewSource() {
		fatalError = null;
		milestones.reset();
		infoOverlay.reset();
		player.reset();
		captions.reset();
		progress.reset();
		mobile.reset();
	}

	const { media, progress, silentAudio, videoDecode } =
		createPlaybackDiagnostics({
			src: () => src,
			video: () => video,
			startTime: () => startTime,
			transport,
			audioRisky: () => audioRisky,
			videoRisky: () => videoRisky,
			fatalError: () => fatalError,
			onLoad: resetForNewSource,
			onFatal: (message) => {
				fatalError = message;
				onUnplayable?.(transport.currentTime || startTime);
			},
			audioPreference: () => ({
				languages: audioLanguages,
				track: initialAudioTrack,
			}),
			tryFix: (reason) => fixSource(reason),
			onProgress: (position, total) => reportProgress?.(position, total),
		});
	// Read once: a save that lands after a navigation still belongs to this video.
	const reportProgress = untrack(() => onProgress);

	createMediaSession({
		video: () => video,
		title: () => title,
		subheading: () => subheading,
		artwork: () => posterImage ?? poster,
		seek: player.seek,
		onNext: () => onNext,
	});

	let shortcutsOpen = $state(false);

	// `?playerdebug=1`: how long each seek takes, shown over the picture
	// (see `debug-log.ts`). Off by default, and nothing is measured then.
	let debugLines = $state.raw<readonly string[]>([]);
	$effect(() => {
		if (!playerDebugEnabled()) {
			return;
		}
		return onPlayerLog((lines) => {
			debugLines = lines;
		});
	});
	$effect(() => {
		const el = video;
		if (!(el && playerDebugEnabled())) {
			return;
		}
		let began = 0;
		const onSeekStart = () => {
			began = performance.now();
		};
		const onSeekEnd = () => {
			playerLog(media.fixActive ? "seeked (fix)" : "seeked (native)", {
				at: el.currentTime,
				ms: performance.now() - began,
			});
		};
		el.addEventListener("seeking", onSeekStart);
		el.addEventListener("seeked", onSeekEnd);
		return () => {
			el.removeEventListener("seeking", onSeekStart);
			el.removeEventListener("seeked", onSeekEnd);
		};
	});

	// The in-browser fix for a file this browser can't play as is. The swap
	// shows the stream loader, which says so when the audio is being converted.
	let convertingAudio = $state(false);
	async function fixSource(reason: TransmuxReason) {
		const fixed = await media.fix(reason);
		if (fixed) {
			transport.loading = true;
			convertingAudio = media.convertingAudio;
		}
		return fixed;
	}

	// Subtitle files are fetched + converted to WebVTT in the browser, on
	// demand : never proxied through the server.
	const captions = createSubtitleController({
		tracks: () => subtitles,
		video: () => video,
		fileTracks: () => fileSubtitleTracks,
		// The file's own subtitles come through the in-browser fix only.
		openFileTracks: async () =>
			media.fixActive || (await fixSource("subtitles")),
		preferredLanguage: () => preferredLanguage,
		initialOffset: () => initialSubtitleOffset,
		onOffset: (offset) => onPlaybackSettings?.({ subtitleOffset: offset }),
	});

	// Cast to a TV via whichever API the browser has (Remote Playback /
	// AirPlay). The button hides itself when there's no device to cast to.
	const remotePlayback = createRemotePlayback({ video: () => video });

	// A Matroska file's own text subtitles, listed from its header while it
	// plays as is (`<video>` shows none of them); picking one switches to the
	// in-browser fix, which reads them.
	let fileSubtitleTracks = $state.raw<MkvTextTrack[]>([]);
	$effect(() => {
		const current = src;
		fileSubtitleTracks = [];
		if (!current || current.toLowerCase().includes(".m3u8")) {
			return;
		}
		const controller = new AbortController();
		void fileTextTracks(current, controller.signal).then((found) => {
			if (!controller.signal.aborted) {
				fileSubtitleTracks = found;
			}
		});
		return () => controller.abort();
	});

	// Chapter markers : the file's own, read from its container metadata in the
	// browser (never through the server), else the intro / credits segments.
	let embeddedChapters = $state<Chapter[]>([]);
	$effect(() => {
		const current = src;
		embeddedChapters = [];
		if (!current) {
			return;
		}
		const controller = new AbortController();
		// Only from a host that lets this page read it (the file's, or the CDN
		// a resolver link lands on) : asked once, shared with the other readers
		// (see `directSource`).
		void directSource
			.source(current, location.href)
			.then((source) =>
				source ? readChapters(rangeReader(source.url, controller.signal)) : [],
			)
			.then((found) => {
				if (!controller.signal.aborted) {
					embeddedChapters = found;
				}
			});
		return () => controller.abort();
	});
	const chapters = $derived(
		embeddedChapters.length > 0
			? embeddedChapters
			: segmentChapters(
					{ introStart, introEnd, outroStart },
					{
						intro: m.player_chapter_intro(),
						credits: m.player_chapter_credits(),
					},
				),
	);

	// Volume above 100% through Web Audio : see volume-boost.svelte.ts for why a
	// cross-origin file may need a CORS reload first, or can't be boosted.
	const boost = createVolumeBoost({ video: () => video, src: () => src });
	$effect(() => () => boost.dispose());
	async function selectBoost(level: number) {
		if (await boost.set(level)) {
			onPlaybackSettings?.({ boost: level });
		} else {
			toast.error(m.player_boost_unavailable());
		}
	}
	// A restored boost waits for playback, then for a gesture if it must.
	let boostRestored = false;
	function onPlaying() {
		onReady();
		void mobile.enterImmersive();
		convertingAudio = false;
		if (!boostRestored) {
			boostRestored = true;
			if (initialBoost > 1) {
				void boost.restore(initialBoost);
			}
		}
	}

	// The control row's view of the audio tracks : a pick is reported upward.
	const audioControls = {
		get audioTracks() {
			return media.audioTracks;
		},
		get activeAudioTrack() {
			return media.activeAudioTrack;
		},
		selectAudioTrack(id: number) {
			media.selectAudioTrack(id);
			onPlaybackSettings?.({
				audioTrack: id,
				audioLanguage:
					media.audioTracks.find((track) => track.id === id)?.language ?? "",
			});
		},
	};

	// A caption the viewer picked (not the auto-pick) is reported upward.
	function reportCaption(key: string | null) {
		onPlaybackSettings?.({
			subtitleLanguage:
				key === null
					? null
					: (captions.options.find((entry) => entry.key === key)?.lang ?? ""),
		});
	}
	function pickCaption(key: string | null) {
		captions.choose(key);
		reportCaption(key);
	}

	const bufferedEnd = $derived(transport.buffered.at(-1)?.end ?? 0);
	const progressRatio = $derived(
		transport.duration ? transport.currentTime / transport.duration : 0,
	);
	const bufferedRatio = $derived(
		transport.duration ? bufferedEnd / transport.duration : 0,
	);

	const cueFontSize = $derived(subtitleFontSize(subtitleSize));
	const cueBackground = $derived(
		subtitleBackground ? "rgba(0,0,0,0.75)" : "transparent",
	);
	const cueShadow = $derived(
		subtitleOutline
			? "-0.06em -0.06em 0 #000, 0.06em -0.06em 0 #000, -0.06em 0.06em 0 #000, 0.06em 0.06em 0 #000"
			: "none",
	);

	// No controls until the first frame: until then the source may still turn
	// out not to play here, and go to mpv or the error screen instead.
	let started = $state(false);

	function onReady() {
		started = true;
		progress.begin();
		transport.loading = false;
		transport.ended = false;
		captions.trySelectPreferred();
	}

	// A tap on the picture shows / hides the controls (and retries a refused
	// auto-fullscreen) : `controlsVisible` is what they were when it began.
	function touchTap(controlsVisible: boolean) {
		mobile.onTap();
		if (controlsVisible && !transport.paused && !panels.panelOpen) {
			transport.controlsVisible = false;
		} else {
			player.nudgeControls();
		}
	}

	// Double-tap seek, hold for 2x, swipe for volume / brightness. It takes the
	// touch from `pointerdown` on, single taps included, so `click` skips it.
	const gestures = createTouchGestures({
		enabled: () => touchGestures && mobile.touch && !minimized,
		transport,
		seek: player.seek,
		onTap: touchTap,
	});
	$effect(() => () => gestures.dispose());

	// Whether the controls were up when this tap began : the compat `mousemove`
	// a tap fires before `click` would otherwise always read them as shown.
	// A touch the gestures took never reaches it.
	let tapStart: {
		touch: boolean;
		gesture: boolean;
		controlsVisible: boolean;
	} | null = null;
	function onVideoPointerDown(event: PointerEvent) {
		tapStart = {
			touch: event.pointerType !== "mouse",
			gesture: gestures.pointerdown(event),
			controlsVisible: transport.controlsVisible,
		};
	}
	function onVideoClick() {
		const start = tapStart;
		tapStart = null;
		if (start?.gesture) {
			return;
		}
		if (!start?.touch) {
			player.togglePlay();
			return;
		}
		touchTap(start.controlsVisible);
	}

	// TV remote: Up / Down land on the play button (or the first control when
	// it isn't shown), with the controls brought up around it.
	function focusControls() {
		player.nudgeControls();
		void tick().then(() => {
			const entry =
				container?.querySelector<HTMLElement>("[data-remote-entry]") ??
				container?.querySelector<HTMLElement>("button:not([disabled])");
			entry?.focus();
		});
	}

	// The Android app keeps the screen on while a video plays: a TV would
	// otherwise start its screensaver mid-film.
	$effect(() => {
		keepAndroidAwake(!transport.paused);
		return () => keepAndroidAwake(false);
	});

	// A control keeps focus only while the controls show: once they hide, the
	// remote's arrows go back to seeking.
	$effect(() => {
		if (
			tvMode.active &&
			!transport.controlsVisible &&
			document.activeElement instanceof HTMLElement &&
			container?.contains(document.activeElement)
		) {
			document.activeElement.blur();
		}
	});

	function onKeydown(event: KeyboardEvent) {
		// Moving between the controls with a remote keeps them up.
		if (tvMode.active && container?.contains(document.activeElement)) {
			player.nudgeControls();
		}
		const handled = handlePlayerKey(
			event,
			{
				togglePlay: player.togglePlay,
				seek: player.seek,
				seekToFraction: (fraction) => {
					if (video && Number.isFinite(video.duration)) {
						video.currentTime = video.duration * fraction;
					}
				},
				changeRate: (step) => {
					transport.rate = stepRate(transport.rate, step);
				},
				togglePip: () => void player.togglePip().catch(() => undefined),
				toggleHelp: () => {
					shortcutsOpen = !shortcutsOpen;
				},
				adjustVolume: player.adjustVolume,
				toggleFullscreen: () => void player.toggleFullscreen(),
				toggleMute: () => (transport.muted = !transport.muted),
				cycleCaption: () => {
					const key = captions.cycleCaption();
					if (key !== undefined) {
						reportCaption(key);
					}
				},
				nudgeSubtitles: (delta) => {
					captions.nudgeSubtitleOffset(delta);
					toast(
						m.player_subtitle_delay({
							delay: delayLabel(captions.subtitleOffset),
						}),
						{ id: "subtitle-delay" },
					);
				},
				toggleInfo: () => {
					if (info) {
						panels.toggleInfo();
					}
				},
				next: () => onNext?.(),
				episodes: () => onEpisodes?.(),
				closeMenus: panels.closeMenus,
				paused: () => transport.paused,
				focusControls,
			},
			tvMode.active,
		);
		if (handled) {
			player.nudgeControls();
		}
	}
</script>

<svelte:document
  onfullscreenchange={() => {
    transport.fullscreen = Boolean(document.fullscreenElement);
    mobile.onFullscreenChange();
  }}
/>
<svelte:window onkeydown={onKeydown} />

<div
  bind:this={container}
  data-remote-surface
  role="region"
  aria-label={m.player_region()}
  data-accent={theme.current.accent}
  data-amoled={theme.current.darkStyle === "amoled"}
  class={cn(
    "nuvio-player dark group/player overflow-hidden bg-black text-foreground select-none transition-all duration-500 ease-out",
    minimized
      ? "fixed top-4 left-4 z-50 aspect-video w-52 rounded-xl shadow-2xl ring-1 ring-white/15 sm:w-64"
      : fill
        ? "relative h-full w-full"
        : "relative aspect-video w-full rounded-lg",
  )}
  class:cursor-none={!transport.controlsVisible && !minimized}
  style:--cue-size={cueFontSize}
  style:--cue-color={subtitleColor}
  style:--cue-bg={cueBackground}
  style:--cue-shadow={cueShadow}
  onmousemove={player.nudgeControls}
  onmouseleave={() =>
    !transport.paused &&
    !panels.panelOpen &&
    (transport.controlsVisible = false)}
>
  {#if debugLines.length > 0 && !minimized}
    <ol
      aria-hidden="true"
      class="pointer-events-none absolute top-16 left-2 z-40 max-w-[90%] rounded-md bg-black/75 p-2 font-mono text-[10px] leading-snug text-lime-300"
    >
      {#each debugLines as line, index (index)}
        <li>{line}</li>
      {/each}
    </ol>
  {/if}
  <!-- svelte-ignore a11y_media_has_caption -->
  <video
    bind:this={video}
    bind:paused={transport.paused}
    bind:currentTime={transport.currentTime}
    bind:duration={transport.duration}
    bind:volume={transport.volume}
    bind:muted={transport.muted}
    bind:buffered={transport.buffered}
    autoplay
    class={cn(
      "size-full object-contain",
      gestures.enabled && "touch-none [-webkit-touch-callout:none]",
    )}
    style:filter={gestures.brightness === 1
      ? undefined
      : `brightness(${gestures.brightness})`}
    playsinline
    onloadedmetadata={player.onLoadedMetadata}
    onloadeddata={onReady}
    oncanplay={onReady}
    onplaying={onPlaying}
    onwaiting={player.onWaiting}
    onerror={player.onMediaError}
    onpause={progress.flush}
    onpointerdown={onVideoPointerDown}
    onpointermove={gestures.pointermove}
    onpointerup={gestures.pointerup}
    onpointercancel={gestures.pointercancel}
    oncontextmenu={(event) => gestures.enabled && event.preventDefault()}
    onclick={onVideoClick}
    onended={player.onEndedInternal}
  >
    {#each captions.options as track (track.key)}
      {#if captions.ready[track.key]}
        <track
          data-addon
          kind="subtitles"
          srclang={track.lang}
          label={track.key}
          src={captions.ready[track.key]}
        />
      {/if}
    {/each}
  </video>

  <GestureFeedback feedback={gestures.feedback} />

  <PlayerOverlays
    {poster}
    {posterImage}
    {logo}
    {title}
    {subheading}
    {certification}
    {genres}
    {info}
    {detailHref}
    {minimized}
    loading={transport.loading}
    {started}
    loadingLabel={convertingAudio
      ? m.player_audio_converted()
      : m.player_loading_stream()}
    {fatalError}
    silentAudioIssue={silentAudio.issue}
    videoDecodeIssue={videoDecode.issue}
    {externalUrl}
    {onSources}
    {onBack}
    onDismissSilentAudio={() => silentAudio.dismiss()}
    onDismissVideoDecode={() => videoDecode.dismiss()}
    showSkipIntro={milestones.showSkipIntro}
    onSkipIntro={milestones.skipIntro}
    infoOpen={infoOverlay.open}
    infoAutoOpened={infoOverlay.autoOpened}
    onResumeInfo={() => {
      infoOverlay.close();
      void video?.play();
    }}
    onCloseInfo={infoOverlay.close}
  />

  {#snippet subtitleMenu()}
    <SubtitlePanel
      open={panels.subtitlesOpen}
      options={captions.options}
      activeCaption={captions.activeCaption}
      pendingCaption={captions.pendingCaption}
      failed={captions.failed}
      {preferredLanguage}
      {subtitleSize}
      {subtitleColor}
      {subtitleBackground}
      {subtitleOutline}
      subtitleOffset={captions.subtitleOffset}
      onOpenChange={panels.setSubtitlesOpen}
      onSelect={pickCaption}
      onAppearance={(patch) => onSubtitleAppearance?.(patch)}
      onNudgeOffset={captions.nudgeSubtitleOffset}
    />
  {/snippet}

  {#if !started && !fatalError && !minimized && onBack}
    <button
      type="button"
      onclick={onBack}
      class="absolute top-4 left-4 z-30 flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-sm font-medium text-white ring-1 ring-white/15 backdrop-blur-md transition hover:bg-white/20"
    >
      <ArrowLeftIcon class="size-4" /> {m.common_back()}
    </button>
  {/if}

  {#if started}
  <TransportControls
    {transport}
    {player}
    media={audioControls}
    {minimized}
    fatalError={Boolean(fatalError)}
    infoOpen={infoOverlay.open}
    openMenu={panels.openMenu}
    {title}
    {subheading}
    hasInfo={Boolean(info)}
    onToggleInfo={panels.toggleInfo}
    {onBack}
    {onSources}
    {onParty}
    {partyActive}
    {bufferedRatio}
    {progressRatio}
    {chapters}
    {onNext}
    {onEpisodes}
    subtitleMenu={captions.options.length > 0 ? subtitleMenu : undefined}
    castAvailable={remotePlayback.available}
    casting={remotePlayback.connected}
    onCast={remotePlayback.prompt}
    boost={boost.level}
    boostPending={boost.pending}
    onBoostSelect={selectBoost}
    onMenuOpenChange={panels.setMenuOpen}
  />
  {/if}

  <ShortcutsDialog bind:open={shortcutsOpen} />

  {#if minimized && onRestore}
    <button
      type="button"
      onclick={onRestore}
      aria-label={m.player_back_to_video()}
      class="group/restore absolute inset-0 z-40 flex items-center justify-center bg-black/0 transition hover:bg-black/40 focus-visible:bg-black/40 focus-visible:outline-none"
    >
      <Maximize2Icon
        class="size-8 text-white opacity-0 drop-shadow transition group-hover/restore:opacity-100 group-focus-visible/restore:opacity-100"
      />
    </button>
  {/if}
</div>

<style>
  /* `::cue` only honours a small set of properties; size / colour / plate / outline are it. */
  :global(.nuvio-player video::cue) {
    font-size: var(--cue-size);
    color: var(--cue-color);
    background-color: var(--cue-bg);
    text-shadow: var(--cue-shadow);
    line-height: 1.3;
  }
</style>
