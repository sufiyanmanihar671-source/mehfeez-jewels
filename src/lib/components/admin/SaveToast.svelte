<script lang="ts">
  /**
   * One message for every save / upload in the admin panel:
   *   "Saving…" / "Uploading…"  →  "✓ Saved" (green)  or  the reason it failed (red).
   * It watches the form requests that SvelteKit's `use:enhance` sends (they carry the
   * `x-sveltekit-action` header), so no page has to do anything. Plain (non-enhanced) form
   * posts reload the page; their result is shown from `page.form` when the page opens.
   */
  import { onMount, tick } from 'svelte';
  import { page } from '$app/state';

  type Kind = 'busy' | 'ok' | 'err';
  let toast = $state<{ kind: Kind; text: string } | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;

  function show(kind: Kind, text: string, ms = kind === 'err' ? 7000 : kind === 'ok' ? 2600 : 30000) {
    clearTimeout(timer);
    toast = { kind, text };
    timer = setTimeout(() => (toast = null), ms);
  }

  const DONE: Record<string, string> = {
    delete: 'Deleted',
    deleteImage: 'Photo removed',
    deleteVariant: 'Colour removed',
    cancel: 'Cancelled',
    cancelPayment: 'Payment cancelled',
    toggle: 'Updated',
    move: 'Order changed',
    photo: 'Photo uploaded',
    image: 'Uploaded',
    pay: 'Payment saved'
  };

  function failureText(): string {
    const f = page.form as Record<string, unknown> | null;
    const msg = typeof f?.message === 'string' ? f.message : '';
    const errs = f?.errors && typeof f.errors === 'object' ? Object.values(f.errors as Record<string, string>) : [];
    const first = (msg || errs[0] || '').replace(/^Could not save:\s*/i, '').replace(/\.$/, '');
    return first ? `Not saved — ${first}` : 'Not saved — please check the highlighted fields.';
  }

  onMount(() => {
    // A plain form post reloaded the page: show what happened.
    const f = page.form as Record<string, unknown> | null;
    if (f) {
      if (f.message || f.errors) show('err', failureText());
      else show('ok', '✓ Saved');
    }

    const original = window.fetch;
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
      if (!headers.get('x-sveltekit-action')) return original(input, init);

      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const action = /\?\/([\w-]+)/.exec(url)?.[1] ?? '';
      const body = init?.body;
      const uploading = body instanceof FormData && [...body.values()].some((v) => v instanceof File && v.size > 0);
      show('busy', uploading ? 'Uploading…' : 'Saving…');
      try {
        const res = await original(input, init);
        res
          .clone()
          .json()
          .then(async (r: { type?: string }) => {
            if (r.type === 'success' || r.type === 'redirect') show('ok', `✓ ${DONE[action] ?? (uploading ? 'Uploaded' : 'Saved')}`);
            else if (r.type === 'failure') {
              await tick();
              setTimeout(() => show('err', failureText()), 50);
            } else show('err', 'Not saved — something went wrong. Please try again.');
          })
          .catch(() => (toast = null));
        return res;
      } catch (e) {
        show('err', 'Not saved — no internet connection? Please try again.');
        throw e;
      }
    };
    return () => {
      window.fetch = original;
      clearTimeout(timer);
    };
  });
</script>

{#if toast}
  <div class="toast {toast.kind}" role={toast.kind === 'err' ? 'alert' : 'status'} aria-live="polite">
    {#if toast.kind === 'busy'}<span class="spin" aria-hidden="true"></span>{/if}
    <span>{toast.text}</span>
    {#if toast.kind !== 'busy'}<button type="button" aria-label="Close" onclick={() => (toast = null)}>✕</button>{/if}
  </div>
{/if}

<style>
  .toast {
    position: fixed;
    left: 50%;
    transform: translateX(-50%);
    bottom: calc(84px + env(safe-area-inset-bottom));
    z-index: 90;
    display: flex;
    align-items: center;
    gap: 10px;
    max-width: calc(100vw - 32px);
    padding: 12px 16px;
    border-radius: 12px;
    color: var(--white, #fff);
    font-size: 0.95rem;
    font-weight: 600;
    box-shadow: 0 8px 28px rgba(0, 0, 0, 0.28);
    animation: up 0.18s ease-out;
  }
  @media (min-width: 960px) {
    .toast {
      bottom: 28px;
    }
  }
  .busy {
    background: #302323;
  }
  .ok {
    background: #1d7a3e;
  }
  .err {
    background: #a3122b;
  }
  button {
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
    padding: 0 2px;
    opacity: 0.85;
  }
  .spin {
    width: 16px;
    height: 16px;
    border-radius: 50%;
    border: 2px solid rgba(255, 255, 255, 0.35);
    border-top-color: #fff;
    animation: spin 0.8s linear infinite;
    flex: none;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  @keyframes up {
    from {
      opacity: 0;
      transform: translate(-50%, 8px);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .toast,
    .spin {
      animation: none;
    }
  }
</style>
