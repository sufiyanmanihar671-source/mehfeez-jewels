<script lang="ts">
  import { deserialize } from '$app/forms';
  import { invalidateAll } from '$app/navigation';
  import { page } from '$app/state';
  import Seo from '$lib/components/Seo.svelte';
  import { shrinkImage } from '$lib/compress';
  let { data } = $props();

  /** Upload progress per colour: "3 / 7", or an error. */
  let busy = $state<Record<string, string>>({});
  let errors = $state<Record<string, string>>({});
  let publishing = $state<string | null>(null);
  let notice = $state('');

  async function post(action: string, body: FormData) {
    const res = await fetch(`?/${action}`, { method: 'POST', body, headers: { 'x-sveltekit-action': 'true' } });
    return deserialize(await res.text());
  }

  async function pick(e: Event, productId: string, variantId: string) {
    const input = e.currentTarget as HTMLInputElement;
    const files = [...(input.files ?? [])].filter((f) => f.type.startsWith('image/'));
    input.value = '';
    if (!files.length) return;
    errors[variantId] = '';
    let sent = 0;
    busy[variantId] = `Preparing ${files.length} photo${files.length === 1 ? '' : 's'}…`;
    try {
      for (let i = 0; i < files.length; i += 5) {
        const batch = await Promise.all(files.slice(i, i + 5).map((f) => shrinkImage(f)));
        busy[variantId] = `Uploading ${Math.min(sent + batch.length, files.length)} of ${files.length}…`;
        const body = new FormData();
        body.set('product_id', productId);
        body.set('variant_id', variantId);
        for (const f of batch) body.append('images', f);
        const r = await post('upload', body);
        if (r.type !== 'success') {
          errors[variantId] = r.type === 'failure' ? String((r.data as { message?: string })?.message ?? 'Upload failed') : 'Upload failed';
          break;
        }
        sent += batch.length;
      }
    } catch {
      errors[variantId] = 'No connection — try again.';
    }
    await invalidateAll();
    delete busy[variantId];
  }

  async function setLive(id: string, live: boolean, name: string) {
    publishing = id;
    const body = new FormData();
    body.set('id', id);
    body.set('live', live ? '1' : '0');
    const r = await post('publish', body);
    publishing = null;
    notice = r.type === 'success' ? (live ? `✓ “${name}” is now on the website.` : `“${name}” is back in drafts.`) : 'Could not change it — please try again.';
    await invalidateAll();
  }

  function href(params: Record<string, string | number | null>) {
    const u = new URL(page.url);
    for (const [k, v] of Object.entries(params)) {
      if (v === null || v === '') u.searchParams.delete(k);
      else u.searchParams.set(k, String(v));
    }
    return u.pathname + u.search;
  }
</script>

<Seo title="Add photos — Admin" noindex />

<p><a class="backbtn" href="/admin/products"><span class="arr">←</span> All products</a></p>
<h1>Add photos</h1>
<p class="muted lead">Tap <b>📷 Add</b> on a colour and choose its photos from the gallery — they upload straight away. When every colour has photos, tap <b>Publish</b>.</p>

<a class="shootlink card" href="/admin/products/shoot"><span>📸</span><span><b>Photo shoot mode</b><small>Shoot every colour one after another with the phone camera — photos go to the right colour by themselves.</small></span><span class="go">→</span></a>

<div class="bar">
  <div class="tabs" role="tablist">
    <a role="tab" aria-selected={data.show === 'draft'} class:on={data.show === 'draft'} href={href({ show: null, page: null })}>Drafts</a>
    <a role="tab" aria-selected={data.show === 'all'} class:on={data.show === 'all'} href={href({ show: 'all', page: null })}>All designs</a>
  </div>
  <form method="GET" class="search">
    {#if data.show === 'all'}<input type="hidden" name="show" value="all" />{/if}
    <input type="search" name="q" value={data.q} placeholder="Search SKU or name" aria-label="Search designs" />
  </form>
</div>

{#if notice}<div class="alert alert--success" role="status">{notice}</div>{/if}

{#if !data.designs.length}
  <div class="card empty">
    {#if data.show === 'draft' && !data.q}
      <p><b>No drafts waiting.</b> Every design is already on the website.</p>
      <p><a href="/admin/products/import">⬆ Bulk upload more designs</a> · <a href={href({ show: 'all' })}>Show all designs</a></p>
    {:else}
      <p>No designs found.</p>
    {/if}
  </div>
{/if}

<div class="designs">
  {#each data.designs as d (d.id)}
    {@const missing = d.colours.filter((c) => c.count === 0).length}
    <section class="card design">
      <div class="dhead">
        <div>
          <strong>{d.name}</strong>
          <span class="sku">{d.sku}</span>
          <span class="pill" class:live={d.live}>{d.live ? 'On website' : 'Draft'}</span>
        </div>
        <a class="edit" href="/admin/products/{d.id}">Edit</a>
      </div>
      <ul class="colours">
        {#each d.colours as c (c.id)}
          <li>
            <span class="thumb">{#if c.thumb}<img src={c.thumb} alt="" loading="lazy" />{:else}<span>—</span>{/if}</span>
            <span class="cname">{c.name}</span>
            <span class="count" class:ok={c.count > 0}>
              {#if busy[c.id]}{busy[c.id]}{:else if c.count}✓ {c.count} photo{c.count === 1 ? '' : 's'}{:else}No photos{/if}
            </span>
            <label class="add" class:disabled={!!busy[c.id]}>
              <input type="file" accept="image/*" multiple disabled={!!busy[c.id]} onchange={(e) => pick(e, d.id, c.id)} />
              📷 {c.count ? 'More' : 'Add'}
            </label>
            {#if errors[c.id]}<span class="err">⚠ {errors[c.id]}</span>{/if}
          </li>
        {/each}
        {#if !d.colours.length}<li class="muted">This design has no colours — add them in Edit.</li>{/if}
      </ul>
      <div class="dfoot">
        {#if d.live}
          <button class="btn btn--outline btn--sm" type="button" disabled={publishing === d.id} onclick={() => setLive(d.id, false, d.name)}>Move back to drafts</button>
          <a class="muted small" href="/products/{d.slug}" target="_blank" rel="noopener">View on website ↗</a>
        {:else}
          <button class="btn btn--sm" type="button" disabled={publishing === d.id || !d.colours.length} onclick={() => setLive(d.id, true, d.name)}>
            {publishing === d.id ? 'Publishing…' : 'Publish'}
          </button>
          {#if missing}<span class="warn">{missing} colour{missing === 1 ? '' : 's'} still without photos</span>{/if}
        {/if}
      </div>
    </section>
  {/each}
</div>

{#if data.pages > 1}
  <nav class="pager" aria-label="Pages">
    {#if data.page > 1}<a href={href({ page: data.page - 1 })}>← Previous</a>{/if}
    <span>Page {data.page} of {data.pages}</span>
    {#if data.page < data.pages}<a href={href({ page: data.page + 1 })}>Next →</a>{/if}
  </nav>
{/if}

<style>
  .shootlink { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 12px; align-items: center; padding: 12px 14px; margin-bottom: 14px; text-decoration: none; color: inherit; border: 1px solid rgba(101, 13, 38, 0.25); }
  .shootlink > span:first-child { font-size: 1.6rem; }
  .shootlink b { display: block; color: var(--burgundy); }
  .shootlink small { color: #756666; font-size: 0.82rem; }
  .shootlink .go { font-size: 1.3rem; color: var(--burgundy); font-weight: 700; }
  .lead { margin-bottom: 14px; }
  .bar { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; justify-content: space-between; margin-bottom: 12px; }
  .tabs { display: inline-flex; border: 1px solid rgba(101, 13, 38, 0.25); border-radius: 999px; overflow: hidden; }
  .tabs a { padding: 7px 16px; font-weight: 600; font-size: 0.9rem; color: var(--burgundy); text-decoration: none; }
  .tabs a.on { background: var(--burgundy); color: #fff; }
  .search input { min-width: 220px; }
  .empty { text-align: center; }
  .designs { display: grid; gap: 12px; }
  .design { padding: 14px; }
  .dhead { display: flex; justify-content: space-between; gap: 10px; align-items: flex-start; }
  .dhead strong { font-size: 1.05rem; margin-right: 6px; }
  .sku { font-size: 0.8rem; color: #756666; margin-right: 6px; }
  .pill { font-size: 0.72rem; font-weight: 700; padding: 2px 9px; border-radius: 999px; background: #f3e9e1; color: #756666; white-space: nowrap; }
  .pill.live { background: #e7f4ea; color: #1d6b38; }
  .edit { font-size: 0.86rem; font-weight: 600; white-space: nowrap; }
  .colours { list-style: none; margin: 10px 0 0; padding: 0; display: grid; gap: 6px; }
  .colours li { display: grid; grid-template-columns: 44px minmax(0, 1fr) auto auto; gap: 10px; align-items: center; padding: 6px 8px; border: 1px solid rgba(48, 35, 35, 0.1); border-radius: 10px; background: #fff; }
  .colours li.muted { display: block; }
  .thumb { width: 44px; height: 44px; border-radius: 8px; background: #f8f1e9; display: grid; place-items: center; overflow: hidden; color: #b9a9a9; }
  .thumb img { width: 100%; height: 100%; object-fit: cover; }
  .cname { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .count { font-size: 0.82rem; color: #a3122b; white-space: nowrap; }
  .count.ok { color: #1d6b38; font-weight: 600; }
  .add { position: relative; display: inline-flex; align-items: center; justify-content: center; min-height: 38px; padding: 6px 14px; border-radius: 999px; background: var(--burgundy); color: #fff; font-weight: 700; font-size: 0.88rem; cursor: pointer; white-space: nowrap; }
  .add input { position: absolute; inset: 0; opacity: 0; cursor: pointer; width: 100%; }
  .add.disabled { opacity: 0.55; pointer-events: none; }
  .err { grid-column: 2 / -1; font-size: 0.8rem; color: #a3122b; font-weight: 600; }
  .dfoot { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-top: 10px; }
  .warn { font-size: 0.82rem; color: #8b5a00; }
  .small { font-size: 0.82rem; }
  .pager { display: flex; gap: 14px; justify-content: center; align-items: center; margin: 18px 0; }
  @media (max-width: 520px) {
    .colours li { grid-template-columns: 40px minmax(0, 1fr) auto; }
    .thumb { width: 40px; height: 40px; }
    .count { grid-column: 2; grid-row: 2; }
    .add { grid-row: 1 / span 2; grid-column: 3; }
    .search input { min-width: 0; width: 100%; }
    .search { flex: 1; }
  }
</style>
