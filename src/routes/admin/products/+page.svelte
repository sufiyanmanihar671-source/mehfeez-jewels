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
  function pageHref(n: number) {
    const u = new URL(page.url);
    u.searchParams.set('page', String(n));
    return u.pathname + u.search;
  }
</script>

<Seo title="Products — Admin" noindex />

<div class="toolbar">
  <h1>Products &amp; wholesale prices</h1>
  <a class="btn btn--sm" href="/admin/products/new">Add product</a>
</div>
{#if form?.message}<div class="alert alert--error">{form.message}</div>{/if}
{#if form?.quickSaved}<div class="alert alert--success">Saved.</div>{/if}

<form class="filters" method="GET" style="margin-bottom: 10px">
  <input type="search" name="q" placeholder="Search name or SKU" value={data.q} aria-label="Search products" />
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
  <button class="btn btn--sm" type="submit">Filter</button>
</form>
<p class="muted small">{data.total} product{data.total === 1 ? '' : 's'} · Prices here are <b>before GST</b> (the website adds {data.settings?.gst_rate ?? 3}% GST). Designs with colours show totals — tap <b>Manage</b> to edit each colour. Single designs can be edited here. Tap the name to edit photos and details.</p>

<div class="table-wrap">
  <table class="rt">
    <thead>
      <tr><th>Product</th><th>Category</th><th>Wholesale price</th><th>Stock</th><th>Status</th><th>Colours</th><th></th></tr>
    </thead>
    <tbody>
      {#each data.products as p (p.id)}
        {@const bp = base(p as Row)}
        {@const fid = `q-${p.id}`}
        <tr>
          <td class="prod">
            <a class="prod-link" href={`/admin/products/${p.id}`}>
              {#if thumb(p as Row)}<img class="th" src={thumb(p as Row)} alt="" loading="lazy" width="48" height="60" />{:else}<span class="th ph"></span>{/if}
              <span><strong>{p.name}</strong><br /><span class="muted">{p.sku}</span></span>
            </a>
          </td>
          <td class="hide-sm">{(p.category as unknown as { name: string } | null)?.name ?? '—'}</td>
          {#if colours(p as Row).length}
            <td data-label="Starting price">{start(p as Row) != null ? `From ${bp?.currency ?? 'INR'} ${start(p as Row)}` : '—'}</td>
            <td data-label="Total stock">{total(p as Row)} pcs{#if low(p as Row)} <span class="badge badge--dark">Low / out</span>{/if}</td>
          {:else}
          <td class="price" data-label="Wholesale price">
            <input form={fid} name="price" type="number" step="0.01" min="0" value={bp?.price ?? ''} aria-label="Wholesale price" placeholder="—" />
            <input form={fid} name="currency" type="text" maxlength="3" value={bp?.currency ?? 'INR'} aria-label="Currency" class="cur" />
          </td>
          <td class="stock" data-label="Stock">
            <select form={fid} name="stock_status" aria-label="Stock status">
              {#each Object.entries(STOCK_LABELS) as [k, label]}<option value={k} selected={p.stock_status === (k as StockStatus)}>{label}</option>{/each}
            </select>
            <input form={fid} name="stock_quantity" type="number" min="0" value={p.stock_quantity ?? ''} aria-label="Stock quantity" placeholder="qty" class="num" />
          </td>
          {/if}
          <td data-label="Status">
            {#if p.is_published}<span class="badge badge--solid">Live</span>{:else}<span class="badge badge--muted">Draft</span>{/if}
            {#if p.is_featured}<span class="badge">Featured</span>{/if}
          </td>
          <td data-label="Colours"><a href={`/admin/products/${p.id}`}>{colours(p as Row).length ? `${colours(p as Row).length} colour${colours(p as Row).length === 1 ? '' : 's'}` : 'Add colours'}</a></td>
          <td class="save">
            {#if !colours(p as Row).length}
              <form id={fid} method="POST" action="?/quick" use:enhance={() => async ({ update }) => update({ reset: false })}>
                <input type="hidden" name="id" value={p.id} />
                <button class="btn btn--sm" type="submit">Save</button>
              </form>
            {:else}<a class="btn btn--sm btn--outline" href={`/admin/products/${p.id}`}>Manage</a>{/if}
          </td>
        </tr>
      {:else}
        <tr><td colspan="7" class="muted">No products yet. <a href="/admin/products/new">Add your first product</a>.</td></tr>
      {/each}
    </tbody>
  </table>
</div>

{#if data.pages > 1}
  <nav class="pager">
    {#if data.page > 1}<a href={pageHref(data.page - 1)}>← Previous</a>{/if}
    <span>Page {data.page} of {data.pages}</span>
    {#if data.page < data.pages}<a href={pageHref(data.page + 1)}>Next →</a>{/if}
  </nav>
{/if}

<style>
  .small { font-size: 0.85rem; }
  .prod-link { display: flex; align-items: center; gap: 10px; text-decoration: none !important; color: var(--charcoal); }
  .prod-link strong { color: var(--burgundy); }
  .th { width: 48px; height: 60px; object-fit: cover; border-radius: var(--radius); display: block; }
  .ph { background: var(--ivory); border: 1px solid var(--charcoal-08); }
  td input, td select { min-height: 38px; padding: 6px 8px; font-size: 0.9rem; }
  .price { display: flex; gap: 4px; min-width: 170px; }
  .price input:first-child { width: 110px; }
  .cur { width: 60px; text-transform: uppercase; }
  .num { width: 80px; }
  .stock { min-width: 220px; }
  .stock select { width: 140px; margin-bottom: 4px; }
  .pager { display: flex; gap: 16px; justify-content: center; margin-top: 18px; }
  @media (max-width: 759px) {
    .price, .stock { display: flex !important; flex-wrap: wrap; gap: 6px; min-width: 0; }
    .price::before, .stock::before { flex-basis: 100%; }
    .price input:first-child { flex: 1; width: auto; }
    .stock select { flex: 1; width: auto; margin: 0; }
    .num { width: 90px; }
    .save .btn { width: 100%; min-height: 42px; margin-top: 6px; }
  }
</style>
