<script lang="ts">
  import { enhance } from '$app/forms';
  import { page } from '$app/state';
  import Seo from '$lib/components/Seo.svelte';
  import ProductFields from '$lib/components/admin/ProductFields.svelte';
  import ColourVariants from '$lib/components/admin/ColourVariants.svelte';
  import { compressImages } from '$lib/compress';
  import { STOCK_LABELS } from '$lib/format';
  let { data, form } = $props();
  const p = $derived(data.product);
  const shared = $derived((p.images ?? []).filter((i) => !i.variant_id));
  const base = $derived(data.prices.find((x) => x.variant_id === null) ?? null);
  const vPrice = (id: string) => data.prices.find((x) => x.variant_id === id);
  let uploading = $state(false);
  let compressing = $state(false);
  const keep = () => async ({ update }: { update: (o?: { reset?: boolean }) => Promise<void> }) => update({ reset: false });
</script>

<Seo title={`${p.name} — Admin`} noindex />

<p class="crumbs"><a class="backbtn" href="/admin/products"><span class="arr">←</span> All products</a><a href={`/products/${p.slug}`} target="_blank">View on website ↗</a></p>
<h1>{p.name}</h1>
{#if page.url.searchParams.get('created')}<div class="alert alert--success">Product created{page.url.searchParams.get('photo_error') ? '' : ' with its photos'}. You can add more photos below.</div>{/if}
{#if page.url.searchParams.get('photo_error')}<div class="alert alert--error">The product was saved, but some photos could not be uploaded. Please add them again below.</div>{/if}
{#if form?.message}<div class="alert alert--error">{form.message}</div>{/if}
{#if form?.saved}<div class="alert alert--success">Product details saved.</div>{/if}

<ColourVariants product={p} prices={data.prices} costs={data.costs} movements={data.movements} {form} threshold={data.settings?.low_stock_threshold ?? 10} ready={data.colourColumns} />

  <section class="card photos">
    <h2>Shared photos</h2>
    <p class="muted small">Used for any colour that has no photos of its own. Put each colour's photos inside that colour (above).</p>
    {#if form?.imageMessage}<div class="alert alert--error">{form.imageMessage}</div>{/if}
    {#if shared.length}
      <div class="imgs">
        {#each shared as img, i (img.id)}
          <div class="img">
            <img src={img.url} alt={img.alt ?? ''} loading="lazy" width="120" height="150" />
            {#if i === 0}<span class="badge badge--solid cover">Cover</span>{/if}
            <div class="img-acts">
              {#if i > 0}
                <form method="POST" action="?/coverImage" use:enhance><input type="hidden" name="image_id" value={img.id} /><button type="submit">Make cover</button></form>
              {/if}
              <form method="POST" action="?/deleteImage" use:enhance={({ cancel }) => { if (!confirm('Delete this image?')) cancel(); }}>
                <input type="hidden" name="image_id" value={img.id} /><button type="submit">Delete</button>
              </form>
            </div>
          </div>
        {/each}
      </div>
    {:else}<p class="muted">No images yet.</p>{/if}
    <form
      method="POST"
      action="?/uploadImages"
      enctype="multipart/form-data"
      use:enhance={() => {
        uploading = true;
        return async ({ update }) => {
          await update();
          uploading = false;
        };
      }}
    >
      <div class="field">
        <label for="imgs">Add photos (from gallery or camera)</label>
        <input id="imgs" name="images" type="file" multiple accept="image/jpeg,image/png,image/webp,image/avif" use:compressImages={{ onbusy: (b) => (compressing = b) }} />
        <span class="hint">JPG, PNG or WebP. Photos are optimised automatically before upload.</span>
      </div>
      <div class="field" style="margin-top: 10px">
        <label for="alt">Photo description (for Google)</label>
        <input id="alt" name="alt" value={p.name} />
      </div>
      <button class="btn btn--sm btn--block" type="submit" disabled={uploading || compressing} style="margin-top: 12px">
        {compressing ? 'Optimising…' : uploading ? 'Uploading…' : 'Upload photos'}
      </button>
    </form>
  </section>


<div class="layout">
  <form class="card" method="POST" action="?/save" novalidate use:enhance={keep}>
    <h2>Product details</h2>
    <ProductFields product={p} price={base} categories={data.allCategories} values={(form?.values as Record<string, unknown>) ?? null} errors={form?.errors ?? {}} />
    <div class="savebar">
      {#if form?.saved}<span class="ok">✓ Saved</span>{/if}
      <button class="btn" type="submit">Save product</button>
    </div>
  </form>

  <div class="side">


    <section class="card">
      <h2>Delete product</h2>
      <p class="muted small">Removes the product, its images, variations and prices permanently.</p>
      <form method="POST" action="?/delete" use:enhance={({ cancel }) => { if (!confirm(`Delete “${p.name}” permanently?`)) cancel(); }}>
        <button class="btn btn--sm btn--danger" type="submit">Delete product</button>
      </form>
    </section>
  </div>
</div>

<style>
  .layout { display: grid; gap: 20px; }
  .photos { margin-bottom: 20px; }
  .photos .imgs { grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); }
  .crumbs { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; font-size: 0.9rem; }
  .savebar { display: flex; align-items: center; justify-content: flex-end; gap: 12px; margin-top: 18px; }
  .savebar .ok { color: #2f6b3a; font-weight: 600; font-size: 0.9rem; }
  @media (max-width: 959px) {
    .savebar { position: sticky; bottom: calc(64px + env(safe-area-inset-bottom)); z-index: 5; margin: 18px -16px -16px; padding: 10px 16px; background: var(--white); border-top: 1px solid var(--burgundy-15); box-shadow: 0 -8px 20px -14px rgba(0,0,0,0.35); }
    .savebar .btn { flex: 1; }
    }
  .img-acts button { min-height: 30px; }
  @media (min-width: 1200px) { .layout { grid-template-columns: 1.3fr 1fr; align-items: start; } }
  .side { display: grid; gap: 20px; }
  h2 { font-size: 1.4rem; margin: 0 0 14px; }
  .small { font-size: 0.85rem; }
  .imgs { display: grid; grid-template-columns: repeat(auto-fill, minmax(110px, 1fr)); gap: 10px; margin-bottom: 18px; }
  .img { position: relative; border: 1px solid var(--charcoal-08); border-radius: var(--radius); overflow: hidden; background: var(--white); }
  .img img { width: 100%; aspect-ratio: 4/5; object-fit: cover; }
  .cover { position: absolute; top: 6px; left: 6px; }
  .img-acts { display: flex; justify-content: space-between; padding: 4px; }
  .img-acts button { background: none; border: 0; color: var(--burgundy); font: inherit; font-size: 0.75rem; cursor: pointer; padding: 2px 4px; }
</style>
