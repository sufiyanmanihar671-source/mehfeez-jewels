<script lang="ts">
  import { enhance } from '$app/forms';
  import { page } from '$app/state';
  import Seo from '$lib/components/Seo.svelte';
  import { STOCK_LABELS } from '$lib/format';
  import type { StockStatus } from '$lib/types';
  let { data, form } = $props();

  type Row = (typeof data.products)[number] & { prices?: { price: number; currency: string; variant_id: string | null }[] };
  const base = (p: Row) => p.prices?.find((x) => x.variant_id === null) ?? null;
  const thumb = (p: Row) => [...((p.images as { url: string; sort_order: number; variant_id?: string | null }[]) ?? [])].sort((a, b) => a.sort_order - b.sort_order)[0]?.url;
  type Colour = { id: string; name: string; stock_quantity: number | null; stock_status: StockStatus; is_active?: boolean };
  const colours = (p: Row) => (((p as unknown as { variants?: Colour[] }).variants ?? []) as Colour[]).filter((c) => c.is_active !== false);
  const total = (p: Row) => colours(p).reduce((t, c) => t + (c.stock_quantity ?? 0), 0);
  const start = (p: Row) => {
    const all = (p.prices ?? []).map((x) => x.price);
    return all.length ? Math.min(...all) : null;
  };
  const low = (p: Row) => colours(p).some((c) => c.stock_status === 'out_of_stock' || c.stock_quantity === 0 || (c.stock_quantity != null && c.stock_quantity <= (data.settings?.low_stock_threshold ?? 10)));
  const money = (v: number | null | undefined, cur = 'INR') =>
    v == null ? '—' : cur === 'INR' ? `₹${Number(v).toLocaleString('en-IN')}` : `${cur} ${Number(v).toLocaleString('en-IN')}`;
  /** One stock word + tone for the pill. */
  const stockOf = (p: Row): { label: string; tone: 'ok' | 'low' | 'out' | 'mto' } => {
    if (colours(p).length) {
      const t = total(p);
      if (t === 0) return { label: 'Out of stock', tone: 'out' };
      return low(p) ? { label: `${t} pcs · some low`, tone: 'low' } : { label: `${t} pcs`, tone: 'ok' };
    }
    const st = p.stock_status as StockStatus;
    const q = p.stock_quantity as number | null;
    const tone = st === 'out_of_stock' ? 'out' : st === 'low_stock' ? 'low' : st === 'made_to_order' ? 'mto' : 'ok';
    return { label: q != null && st !== 'out_of_stock' ? `${q} pcs · ${STOCK_LABELS[st]}` : STOCK_LABELS[st], tone };
  };
  let editing = $state<string | null>(null);
  const filtered = $derived(Boolean(data.q || data.category || data.status || data.sort === 'oldest'));

  function pageHref(n: number) {
    const u = new URL(page.url);
    u.searchParams.set('page', String(n));
    return u.pathname + u.search;
  }
</script>

<Seo title="Products — Admin" noindex />

<header class="head">
  <div>
    <h1>Products</h1>
    <p class="sub">{data.total} design{data.total === 1 ? '' : 's'} · wholesale prices, stock and colours</p>
  </div>
  <div class="headbtns">
    <a class="btn btn--outline" href="/admin/products/import">⬆ Bulk upload (Excel)</a>
    <a class="btn btn--outline" href="/admin/products/photos">📷 Add photos</a>
    <a class="btn btn--outline" href="/admin/products/shoot">📸 Photo shoot</a>
    <a class="btn" href="/admin/products/new">+ Add product</a>
  </div>
</header>

{#if form?.message}<div class="alert alert--error">{form.message}</div>{/if}
{#if form?.quickSaved}<div class="alert alert--success">Saved.</div>{/if}

<form class="filters" method="GET">
  <input class="q" type="search" name="q" placeholder="Search by name or SKU" value={data.q} aria-label="Search products" />
  <select name="category" aria-label="Category">
    <option value="">All categories</option>
    <option value="none" selected={data.category === 'none'}>Uncategorised</option>
    {#each data.allCategories as c}<option value={c.id} selected={data.category === c.id}>{c.name}</option>{/each}
  </select>
  <select name="status" aria-label="Status">
    <option value="">Live &amp; draft</option>
    <option value="live" selected={data.status === 'live'}>Live only</option>
    <option value="draft" selected={data.status === 'draft'}>Draft only</option>
  </select>
  <select name="sort" aria-label="Order">
    <option value="newest">Newest first</option>
    <option value="oldest" selected={data.sort === 'oldest'}>Oldest first</option>
  </select>
  <button class="btn btn--sm" type="submit">Apply</button>
  {#if filtered}<a class="clear" href="/admin/products">Clear</a>{/if}
</form>

<ul class="list">
  {#each data.products as p (p.id)}
    {@const r = p as Row}
    {@const bp = base(r)}
    {@const cols = colours(r)}
    {@const st = stockOf(r)}
    {@const fid = `q-${p.id}`}
    <li class="card" class:open={editing === p.id}>
      <a class="pic" href={`/admin/products/${p.id}`} tabindex="-1" aria-hidden="true">
        {#if thumb(r)}<img src={thumb(r)} alt="" loading="lazy" width="72" height="90" />{:else}<span class="ph">No photo</span>{/if}
      </a>

      <div class="info">
        <a class="name" href={`/admin/products/${p.id}`}>{p.name}</a>
        <p class="meta">
          <span class="sku">{p.sku}</span>
          <span class="dot">·</span>
          <span>{(p.category as unknown as { name: string } | null)?.name ?? 'Uncategorised'}</span>
        </p>
        <p class="tags">
          {#if p.is_published}<span class="tag tag--live">Live</span>{:else}<span class="tag tag--draft">Draft</span>{/if}
          {#if p.is_featured}<span class="tag">Featured</span>{/if}
          <span class="tag tag--plain">{cols.length ? `${cols.length} colour${cols.length === 1 ? '' : 's'}` : 'No colours'}</span>
        </p>
      </div>

      <div class="fig">
        <span class="lbl">{cols.length > 1 ? 'From' : 'Wholesale'}</span>
        <strong class="price">{cols.length ? money(start(r), bp?.currency ?? 'INR') : money(bp?.price, bp?.currency ?? 'INR')}</strong>
      </div>

      <div class="fig">
        <span class="lbl">Stock</span>
        <span class={`pill pill--${st.tone}`}><i></i>{st.label}</span>
      </div>

      <div class="acts">
        {#if !cols.length}
          <button class="btn btn--sm btn--outline" type="button" aria-expanded={editing === p.id} onclick={() => (editing = editing === p.id ? null : p.id)}>
            {editing === p.id ? 'Close' : 'Quick edit'}
          </button>
        {/if}
        <a class="btn btn--sm" href={`/admin/products/${p.id}`}>{cols.length ? 'Manage' : 'Open'}</a>
      </div>

      {#if editing === p.id && !cols.length}
        <form
          id={fid}
          class="quick"
          method="POST"
          action="?/quick"
          use:enhance={() => async ({ update, result }) => {
            await update({ reset: false });
            if (result.type === 'success') editing = null;
          }}
        >
          <input type="hidden" name="id" value={p.id} />
          <input type="hidden" name="currency" value="INR" />
          <label>Selling price (₹)<input name="price" type="number" inputmode="decimal" step="0.01" min="0" value={bp?.price ?? ''} placeholder="Price" /></label>
          <label>Stock status
            <select name="stock_status">
              {#each Object.entries(STOCK_LABELS) as [k, label]}<option value={k} selected={p.stock_status === (k as StockStatus)}>{label}</option>{/each}
            </select>
          </label>
          <label>Pieces<input name="stock_quantity" type="number" inputmode="numeric" min="0" value={p.stock_quantity ?? ''} placeholder="Qty" /></label>
          <button class="btn btn--sm" type="submit">Save</button>
        </form>
      {/if}
    </li>
  {:else}
    <li class="empty">
      {#if filtered}No products match. <a href="/admin/products">Clear filters</a>{:else}No products yet. <a href="/admin/products/new">Add your first product</a>{/if}
    </li>
  {/each}
</ul>

{#if data.pages > 1}
  <nav class="pager">
    {#if data.page > 1}<a class="btn btn--sm btn--outline" href={pageHref(data.page - 1)}>← Previous</a>{/if}
    <span>Page {data.page} of {data.pages}</span>
    {#if data.page < data.pages}<a class="btn btn--sm btn--outline" href={pageHref(data.page + 1)}>Next →</a>{/if}
  </nav>
{/if}

<style>
  .headbtns { display: flex; flex-wrap: wrap; gap: 8px; }
  .head { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; flex-wrap: wrap; margin-bottom: 18px; }
  .head h1 { margin: 0; }
  .sub { margin: 4px 0 0; color: var(--muted); font-size: 0.92rem; }

  .filters { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; padding: 12px; background: var(--white); border: 1px solid var(--charcoal-08); border-radius: var(--radius-lg); margin-bottom: 16px; }
  .filters input, .filters select { min-height: 42px; padding: 8px 12px; font-size: 0.92rem; }
  .filters .q { flex: 1 1 240px; }
  .filters select { flex: 0 1 180px; }
  .clear { font-size: 0.88rem; }

  .list { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
  .card {
    display: grid;
    grid-template-columns: 72px minmax(0, 1fr) 130px 170px auto;
    align-items: center;
    gap: 18px;
    padding: 12px 18px 12px 12px;
    background: var(--white);
    border: 1px solid var(--charcoal-08);
    border-radius: var(--radius-lg);
    transition: border-color 0.15s, box-shadow 0.15s;
  }
  .card:hover, .card.open { border-color: var(--burgundy-15); box-shadow: var(--shadow); }
  .pic img, .ph { width: 72px; height: 90px; object-fit: cover; border-radius: 4px; display: grid; place-items: center; }
  .ph { background: var(--ivory); color: var(--muted); font-size: 0.7rem; text-align: center; }

  .info { min-width: 0; display: grid; gap: 4px; }
  .name { font-weight: 600; font-size: 1.02rem; color: var(--burgundy); text-decoration: none; line-height: 1.3; }
  .name:hover { text-decoration: underline; }
  .meta { margin: 0; font-size: 0.85rem; color: var(--muted); display: flex; gap: 6px; flex-wrap: wrap; }
  .sku { font-variant-numeric: tabular-nums; letter-spacing: 0.02em; }
  .dot { opacity: 0.5; }
  .tags { margin: 2px 0 0; display: flex; gap: 6px; flex-wrap: wrap; }
  .tag { font-size: 0.68rem; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; padding: 3px 9px; border-radius: 999px; background: var(--burgundy-08); color: var(--burgundy); }
  .tag--live { background: var(--burgundy); color: var(--white); }
  .tag--draft { background: var(--charcoal-08); color: var(--muted); }
  .tag--plain { background: transparent; border: 1px solid var(--charcoal-15); color: var(--muted); }

  .fig { display: grid; gap: 4px; }
  .lbl { font-size: 0.68rem; letter-spacing: 0.1em; text-transform: uppercase; color: var(--muted); }
  .price { font-size: 1.08rem; color: var(--charcoal); font-variant-numeric: tabular-nums; }
  .pill { display: inline-flex; align-items: center; gap: 7px; font-size: 0.86rem; color: var(--charcoal); }
  .pill i { width: 8px; height: 8px; border-radius: 50%; flex: none; background: #2f7d4f; }
  .pill--low i { background: #c27a12; }
  .pill--out i { background: #8b1938; }
  .pill--out { color: #8b1938; font-weight: 600; }
  .pill--mto i { background: var(--muted); }

  .acts { display: flex; gap: 8px; justify-content: flex-end; }
  .acts .btn { white-space: nowrap; }

  .quick { grid-column: 2 / -1; display: flex; gap: 12px; align-items: flex-end; flex-wrap: wrap; padding: 14px; background: var(--ivory); border-radius: 4px; }
  .quick label { display: grid; gap: 4px; font-size: 0.72rem; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); }
  .quick input, .quick select { min-height: 40px; padding: 6px 10px; font-size: 0.92rem; text-transform: none; letter-spacing: 0; }
  .quick input[name='price'] { width: 150px; }
  .quick input[name='stock_quantity'] { width: 100px; }

  .empty { padding: 32px; text-align: center; color: var(--muted); background: var(--white); border: 1px dashed var(--charcoal-15); border-radius: var(--radius-lg); }
  .pager { display: flex; gap: 16px; align-items: center; justify-content: center; margin-top: 22px; }

  @media (max-width: 1100px) {
    .card { grid-template-columns: 72px minmax(0, 1fr) 120px 150px; }
    .acts { grid-column: 2 / -1; justify-content: flex-start; }
  }
  @media (max-width: 700px) {
    .card { grid-template-columns: 64px minmax(0, 1fr); gap: 10px 14px; padding: 12px; }
    .pic img, .ph { width: 64px; height: 80px; }
    .fig { grid-column: 2; grid-template-columns: 70px 1fr; align-items: center; }
    .acts { grid-column: 1 / -1; }
    .acts .btn { flex: 1; text-align: center; }
    .quick { grid-column: 1 / -1; }
    .quick label, .quick input, .quick select { width: 100% !important; }
    .quick label { flex: 1 1 100%; }
    .quick .btn { width: 100%; }
    .filters select { flex: 1 1 140px; }
  }
</style>
