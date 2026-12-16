<script lang="ts">
  import { deserialize } from '$app/forms';
  import { onMount, untrack } from 'svelte';
  import Seo from '$lib/components/Seo.svelte';
  import { shrinkImage } from '$lib/compress';
  let { data } = $props();

  type Photo = { id: string; url: string };
  type Pending = { key: number; itemIdx: number; file: File; preview: string; state: 'wait' | 'up' | 'fail'; error?: string };

  // Local copy of the list: photos are added here as they upload, without reloading the page.
  let items = $state(untrack(() => data.items.map((it) => ({ ...it, photos: [...it.photos] as Photo[] }))));
  let queue = $state<Pending[]>([]);
  let skipped = $state<Record<string, true>>({});
  let idx = $state(0);
  let notice = $state('');
  let publishing = $state(false);
  let published = $state(0);
  let nextKey = 0;
  const STORE = 'mehfeez-shoot';

  const cur = $derived(items[idx]);
  const pendingOf = (i: number) => queue.filter((q) => q.itemIdx === i);
  const has = (i: number) => items[i].photos.length > 0 || queue.some((q) => q.itemIdx === i && q.state !== 'fail');
  const doneCount = $derived(items.filter((it, i) => it.photos.length > 0 || skipped[it.variantId] || queue.some((q) => q.itemIdx === i)).length);
  const uploading = $derived(queue.filter((q) => q.state !== 'fail').length);
  const failed = $derived(queue.filter((q) => q.state === 'fail').length);
  const designs = $derived(
    items.reduce<{ sku: string; name: string; first: number; productId: string; live: boolean }[]>((acc, it, i) => {
      if (!acc.length || acc[acc.length - 1].productId !== it.productId) acc.push({ sku: it.sku, name: it.name, first: i, productId: it.productId, live: it.live });
      return acc;
    }, [])
  );
  const readyIds = $derived(designs.filter((d) => !d.live && items.some((it) => it.productId === d.productId && it.photos.length > 0)).map((d) => d.productId));
  const missingDesigns = $derived(designs.filter((d) => !d.live && items.some((it, i) => it.productId === d.productId && !has(i) && !skipped[it.variantId])).length);

  onMount(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE) ?? '{}');
      skipped = saved.skipped ?? {};
      const at = items.findIndex((it) => it.variantId === saved.at);
      idx = at >= 0 ? at : Math.max(0, items.findIndex((it) => !it.photos.length && !skipped[it.variantId]));
      if (idx < 0) idx = 0;
    } catch {
      idx = Math.max(0, items.findIndex((it) => !it.photos.length));
    }
    const warn = (e: BeforeUnloadEvent) => {
      if (queue.some((q) => q.state !== 'fail')) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  });
  function remember() {
    try {
      localStorage.setItem(STORE, JSON.stringify({ at: items[idx]?.variantId ?? null, skipped }));
    } catch {
      /* private mode: fine */
    }
  }
  function go(i: number) {
    idx = Math.max(0, Math.min(items.length, i));
    notice = '';
    remember();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function next() {
    go(idx + 1);
  }
  function skip() {
    if (cur && !has(idx)) skipped[cur.variantId] = true;
    next();
  }

  async function post(action: string, body: FormData) {
    const res = await fetch(`?/${action}`, { method: 'POST', body, headers: { 'x-sveltekit-action': 'true' } });
    return deserialize(await res.text());
  }

  function add(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const files = [...(input.files ?? [])].filter((f) => f.type.startsWith('image/'));
    input.value = '';
    if (!cur) return;
    delete skipped[cur.variantId];
    for (const file of files) queue.push({ key: nextKey++, itemIdx: idx, file, preview: URL.createObjectURL(file), state: 'wait' });
    remember();
    run();
  }

  // Uploads one photo at a time in the background, so you can keep shooting.
  let running = false;
  async function run() {
    if (running) return;
    running = true;
    while (true) {
      const job = queue.find((q) => q.state === 'wait');
      if (!job) break;
      job.state = 'up';
      const it = items[job.itemIdx];
      try {
        const body = new FormData();
        body.set('product_id', it.productId);
        body.set('variant_id', it.variantId);
        body.set('image', await shrinkImage(job.file));
        const r = await post('upload', body);
        if (r.type === 'success') {
          it.photos.push((r.data as { photo: Photo }).photo);
          URL.revokeObjectURL(job.preview);
          queue = queue.filter((q) => q.key !== job.key);
          continue;
        }
        job.error = r.type === 'failure' ? String((r.data as { message?: string })?.message ?? 'Upload failed') : 'Upload failed';
      } catch {
        job.error = 'No connection';
      }
      job.state = 'fail';
    }
    running = false;
  }
  function retry(key: number) {
    const j = queue.find((q) => q.key === key);
    if (j) j.state = 'wait';
    run();
  }
  function retryAll() {
    for (const j of queue) if (j.state === 'fail') j.state = 'wait';
    run();
  }
  function drop(key: number) {
    const j = queue.find((q) => q.key === key);
    if (j) URL.revokeObjectURL(j.preview);
    queue = queue.filter((q) => q.key !== key);
  }
  async function removePhoto(i: number, photo: Photo) {
    if (!confirm('Remove this photo?')) return;
    const body = new FormData();
    body.set('image_id', photo.id);
    const r = await post('remove', body);
    if (r.type === 'success') items[i].photos = items[i].photos.filter((p) => p.id !== photo.id);
    else notice = 'Could not remove the photo — try again.';
  }
  async function publishAll() {
    if (!readyIds.length || publishing) return;
    publishing = true;
    const body = new FormData();
    body.set('ids', readyIds.join(','));
    const r = await post('publishAll', body);
    publishing = false;
    if (r.type === 'success') {
      published = (r.data as { published: number }).published;
      const set = new Set(readyIds);
      for (const it of items) if (set.has(it.productId)) it.live = true;
    } else notice = 'Could not publish — please try again.';
  }
</script>

<Seo title="Photo shoot — Admin" noindex />

<div class="top">
  <a class="backbtn" href="/admin/products/photos"><span class="arr">←</span> Add photos</a>
  {#if items.length}<span class="prog"><b>{doneCount}</b> / {items.length} colours done</span>{/if}
</div>
{#if items.length}
  <div class="bar" aria-hidden="true"><span style="width: {(doneCount / items.length) * 100}%"></span></div>
{/if}

{#if uploading || failed}
  <p class="up" role="status">
    {#if uploading}⏳ Uploading {uploading} photo{uploading === 1 ? '' : 's'}… you can keep shooting{/if}
    {#if failed}<span class="bad">⚠ {failed} not uploaded</span> <button class="link" type="button" onclick={retryAll}>Retry</button>{/if}
  </p>
{/if}
{#if notice}<div class="alert alert--error">{notice}</div>{/if}

{#if !items.length}
  <div class="card empty">
    <h1>Photo shoot</h1>
    {#if data.all}
      <p>No designs with colours yet.</p>
    {:else}
      <p><b>No draft designs waiting for photos.</b></p>
      <p><a href="/admin/products/import">⬆ Bulk upload designs</a> first, or <a href="?all=1">shoot photos for designs already on the website</a>.</p>
    {/if}
  </div>
{:else if cur}
  <section class="card now">
    <p class="kicker">Now shoot · colour {cur.n} of {cur.of}</p>
    <h1><span class="sku">{cur.sku}</span> <span class="col">{cur.colour}</span></h1>
    <p class="dname">{cur.name}{#if cur.live}&nbsp;· <i>on website</i>{/if}</p>

    <div class="shots">
      {#each cur.photos as p (p.id)}
        <div class="shot">
          <img src={p.url} alt="" />
          <button type="button" class="x" aria-label="Remove photo" onclick={() => removePhoto(idx, p)}>✕</button>
        </div>
      {/each}
      {#each pendingOf(idx) as q (q.key)}
        <div class="shot" class:fail={q.state === 'fail'}>
          <img src={q.preview} alt="" />
          {#if q.state === 'fail'}
            <button type="button" class="retry" onclick={() => retry(q.key)}>↻ Retry</button>
            <button type="button" class="x" aria-label="Remove" onclick={() => drop(q.key)}>✕</button>
          {:else}
            <span class="spin">⏳</span>
          {/if}
        </div>
      {/each}
    </div>

    <label class="cam">
      <input type="file" accept="image/*" capture="environment" onchange={add} />
      📷 {cur.photos.length || pendingOf(idx).length ? 'Take another photo' : 'Take photo'}
    </label>
    <label class="gal">
      <input type="file" accept="image/*" multiple onchange={add} />
      🖼 Choose from gallery
    </label>

    <div class="nav">
      <button class="btn btn--outline" type="button" disabled={idx === 0} onclick={() => go(idx - 1)}>← Back</button>
      {#if has(idx)}
        <button class="btn" type="button" onclick={next}>Next colour →</button>
      {:else}
        <button class="btn btn--outline" type="button" onclick={skip}>Skip →</button>
      {/if}
    </div>
    {#if items[idx + 1]}
      <p class="nextup">Next: <b>{items[idx + 1].sku}</b> · {items[idx + 1].colour}</p>
    {/if}
  </section>
{:else}
  <section class="card now done">
    <h1>🎉 All colours done</h1>
    {#if published}
      <div class="alert alert--success">✓ {published} design{published === 1 ? '' : 's'} published — they are on the website now.</div>
    {:else if readyIds.length}
      <p>{readyIds.length} draft design{readyIds.length === 1 ? '' : 's'} have photos.{#if missingDesigns} {missingDesigns} still have colours without photos.{/if}</p>
      <button class="btn" type="button" disabled={publishing || uploading > 0} onclick={publishAll}>
        {uploading ? 'Waiting for uploads…' : publishing ? 'Publishing…' : `Publish ${readyIds.length} design${readyIds.length === 1 ? '' : 's'}`}
      </button>
    {:else}
      <p>No new designs to publish.</p>
    {/if}
    <p><button class="link" type="button" onclick={() => go(0)}>Start again from the first colour</button> · <a href="/admin/products/photos">Check photos design by design</a></p>
  </section>
{/if}

{#if items.length}
  <label class="jump">
    Jump to design
    <select onchange={(e) => go(Number((e.currentTarget as HTMLSelectElement).value))} value={String(designs.findLast((d) => d.first <= idx)?.first ?? 0)}>
      {#each designs as d (d.productId)}<option value={String(d.first)}>{d.sku} · {d.name}</option>{/each}
    </select>
  </label>
  {#if !data.all}<p class="muted small">Showing draft designs only · <a href="?all=1">include designs already on the website</a></p>{/if}
{/if}

<style>
  .top { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 8px; }
  .prog { font-size: 0.9rem; color: #756666; }
  .prog b { color: var(--burgundy); }
  .bar { height: 6px; border-radius: 999px; background: #f0e4dc; overflow: hidden; margin-bottom: 12px; }
  .bar span { display: block; height: 100%; background: var(--burgundy); transition: width 0.3s; }
  .up { font-size: 0.86rem; margin: 0 0 10px; color: #756666; display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
  .bad { color: #a3122b; font-weight: 600; }
  .link { background: none; border: 0; padding: 0; color: var(--burgundy); font-weight: 700; text-decoration: underline; cursor: pointer; font: inherit; }
  .empty { text-align: center; }
  .now { text-align: center; padding: 18px 14px; }
  .kicker { margin: 0; font-size: 0.78rem; text-transform: uppercase; letter-spacing: 0.08em; color: #756666; font-weight: 600; }
  .now h1 { margin: 6px 0 2px; line-height: 1.15; font-size: clamp(1.6rem, 6vw, 2.3rem); }
  .sku { display: block; font-size: 0.62em; color: #756666; letter-spacing: 0.04em; }
  .col { color: var(--burgundy); }
  .dname { margin: 0 0 12px; color: #756666; }
  .shots { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin: 0 0 14px; min-height: 8px; }
  .shot { position: relative; width: 84px; height: 84px; border-radius: 10px; overflow: hidden; background: #f8f1e9; border: 1px solid rgba(48, 35, 35, 0.12); }
  .shot img { width: 100%; height: 100%; object-fit: cover; }
  .shot.fail { border: 2px solid #a3122b; }
  .shot .x { position: absolute; top: 3px; right: 3px; width: 24px; height: 24px; border-radius: 50%; border: 0; background: rgba(48, 35, 35, 0.75); color: #fff; font-size: 0.75rem; cursor: pointer; line-height: 1; }
  .spin { position: absolute; inset: 0; display: grid; place-items: center; background: rgba(255, 255, 255, 0.55); font-size: 1.2rem; }
  .retry { position: absolute; left: 4px; right: 4px; bottom: 4px; border: 0; border-radius: 6px; background: #a3122b; color: #fff; font-size: 0.72rem; font-weight: 700; padding: 3px; cursor: pointer; }
  .cam, .gal { position: relative; display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%; border-radius: 14px; font-weight: 700; cursor: pointer; }
  .cam { min-height: 64px; background: var(--burgundy); color: #fff; font-size: 1.15rem; box-shadow: 0 6px 18px rgba(101, 13, 38, 0.25); }
  .gal { min-height: 44px; margin-top: 8px; border: 1px solid rgba(101, 13, 38, 0.3); color: var(--burgundy); background: #fff; font-size: 0.92rem; }
  .cam input, .gal input { position: absolute; inset: 0; opacity: 0; width: 100%; cursor: pointer; }
  .nav { display: grid; grid-template-columns: 1fr 1.6fr; gap: 10px; margin-top: 14px; }
  .nav .btn { min-height: 48px; justify-content: center; }
  .nextup { margin: 10px 0 0; font-size: 0.85rem; color: #756666; }
  .done p { margin: 10px 0; }
  .jump { display: grid; gap: 4px; margin: 16px 0 6px; font-size: 0.85rem; font-weight: 600; color: #756666; }
  .small { font-size: 0.8rem; }
</style>
