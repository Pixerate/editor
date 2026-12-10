<script lang="ts">
  import { mergeVideoMotionBlur, VIDEO_MOTION_BLUR_DEFAULTS, VIDEO_MOTION_BLUR_LIMITS, videoMotionBlurExposure, videoMotionBlurSettings, type VideoEditorController } from '@pixerate/editor/video-editor';
  import { videoEditorStateOf } from './createVideoEditor.svelte.js';

  /**
   * The project's motion blur (#560): an amount that smears moving pictures along the path their
   * transform takes while the shutter is open, the copies drawn along each streak and the shutter
   * angle. Still pictures stay sharp; clips set their own amount in the inspector. Every change is
   * one undo step.
   */
  interface Props {
    controller: VideoEditorController;
    class?: string;
  }

  let { controller, class: className = '' }: Props = $props();
  const view = videoEditorStateOf(() => controller);
  const project = $derived(view.current.project);
  const readOnly = $derived(view.current.readOnly);
  const settings = $derived(videoMotionBlurSettings(project));
  const on = $derived(!!project.motionBlur && project.motionBlur.amount > 0);
  let message = $state<string | null>(null);
  const field = 'h-6 min-w-0 rounded border border-border bg-background px-1 text-xs';
  const row = 'grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-2';

  function change(patch: { amount?: number | null; samples?: number | null; shutterAngle?: number | null }, label: string) {
    try {
      // Removing the amount turns motion blur off altogether.
      const next = patch.amount === null ? null : mergeVideoMotionBlur(project.motionBlur, patch);
      const r = controller.apply({ op: 'set_settings', motionBlur: next }, label);
      message = r.ok ? null : r.error;
    } catch (e) {
      message = (e as Error).message;
    }
  }
  const num = (raw: string) => (raw.trim() === '' ? null : Number(raw));
</script>

<div class="flex flex-col gap-1.5 text-xs {className}" data-video-motion-blur="">
  <div class="flex items-center justify-between">
    <span class="font-medium">Motion blur</span>
    <span class="tabular-nums text-muted-foreground" data-motion-blur-exposure="">{on ? `${Math.round(videoMotionBlurExposure(project, settings.amount) * 10) / 10} ms shutter` : 'Off'}</span>
  </div>
  <label class={row}>
    <span class="text-muted-foreground">Amount</span>
    <span class="flex items-center gap-1">
      <input class="{field} flex-1" type="range" min="0" max="1" step="0.05" aria-label="Motion blur amount" disabled={readOnly} value={settings.amount} oninput={(e) => change({ amount: Number(e.currentTarget.value) }, 'Change motion blur')} />
      <span class="w-8 text-right tabular-nums">{settings.amount.toFixed(2)}</span>
    </span>
  </label>
  <label class={row}>
    <span class="text-muted-foreground">Samples</span>
    {#key project.motionBlur?.samples}
      <input class={field} type="number" min={VIDEO_MOTION_BLUR_LIMITS.samples.min} max={VIDEO_MOTION_BLUR_LIMITS.samples.max} step="1" placeholder={String(VIDEO_MOTION_BLUR_DEFAULTS.samples)} aria-label="Motion blur samples" disabled={readOnly || !project.motionBlur} value={project.motionBlur?.samples ?? ''} onblur={(e) => change({ samples: num(e.currentTarget.value) }, 'Change motion blur samples')} />
    {/key}
  </label>
  <label class={row}>
    <span class="text-muted-foreground">Shutter (°)</span>
    {#key project.motionBlur?.shutterAngle}
      <input class={field} type="number" min={VIDEO_MOTION_BLUR_LIMITS.shutterAngle.min} max={VIDEO_MOTION_BLUR_LIMITS.shutterAngle.max} step="15" placeholder={String(VIDEO_MOTION_BLUR_DEFAULTS.shutterAngle)} aria-label="Motion blur shutter angle" disabled={readOnly || !project.motionBlur} value={project.motionBlur?.shutterAngle ?? ''} onblur={(e) => change({ shutterAngle: num(e.currentTarget.value) }, 'Change motion blur shutter')} />
    {/key}
  </label>
  {#if project.motionBlur && !readOnly}
    <button type="button" class="self-start rounded border border-border px-2 py-0.5" onclick={() => change({ amount: null }, 'Turn off motion blur')}>Turn off</button>
  {/if}
  {#if message}<p class="text-[11px] text-destructive" role="alert">{message}</p>{/if}
</div>
