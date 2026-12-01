<script lang="ts">
  import { STOCK_LABELS, formatPrice, slugify, withGst } from '$lib/format';
  import { compressImages } from '$lib/compress';
  import type { Price, Product } from '$lib/types';

  /**
   * Product form: basics → colours (new product only) → price → details → stock → publish.
   * Colours of an existing design are edited in "Colour variants" on its edit page.
   * Field names are unchanged (see productSchema in $lib/server/validation).
   */
  let {
    product = null,
    price = null,
    categories,
    values = null,
    errors = {},
    withPhotos = false,
    gstRate = 3
  }: {
    product?: Partial<Product> | null;
    price?: Price | null;
    categories: { id: string; name: string }[];
    values?: Record<string, any> | null;
    errors?: Record<string, string>;
    /** "Add product" page: colours and photos are entered together with the design. */
    withPhotos?: boolean;
    /** GST % the website adds to prices (Admin > Settings) */
    gstRate?: number;
  } = $props();

  const v = $derived(values ?? { ...(product ?? {}), price: price?.price ?? '', currency: price?.currency ?? 'INR', price_note: price?.price_note ?? '' });
  const list = (x: unknown) => (Array.isArray(x) ? x.join(', ') : typeof x === 'string' ? x : '');
  const flag = (k: string, def = false) => (values ? !!values[k] : ((product as Record<string, unknown> | null)?.[k] as boolean | undefined) ?? def);
  let priceTyped = $state('');
  $effect.pre(() => {
    priceTyped = v.price === null || v.price === undefined ? '' : String(v.price);
  });
  const shown = (x: string) => (Number(x) > 0 && gstRate > 0 ? `Customers see ${formatPrice(withGst(Number(x), gstRate), 'INR')} (price + ${gstRate}% GST)` : '');
  let name = $state('');
  let slug = $state('');
  let slugTouched = $state(false);
  $effect.pre(() => {
    name = v.name ?? '';
    slug = v.slug ?? '';
    slugTouched = !!v.slug;
  });

  // ---- colours of a NEW design (name, colour code, price, opening stock, photos) ----
  type Row = { id: number; name: string; hex: string; price: string; qty: string };
  let seq = 0;
  let rows = $state<Row[]>([]);
  $effect.pre(() => {
    const kept = (values?.colRows ?? []) as Omit<Row, 'id'>[];
    rows = kept.map((r) => ({ ...r, id: seq++ }));
  });
  const addRow = () => (rows = [...rows, { id: seq++, name: '', hex: '', price: '', qty: '' }]);
  const removeRow = (id: number) => (rows = rows.filter((r) => r.id !== id));
  const hexOk = (h: string) => /^#[0-9A-Fa-f]{6}$/.test(h);
</script>

<!-- 1 · Basics -->
<section class="sec">
  <h3>Design details</h3>
  <div class="grid2">
    <div class="field wide">
      <label for="p-name">Product name <i>*</i></label>
      <input id="p-name" name="name" required bind:value={name} oninput={() => { if (!slugTouched) slug = slugify(name); }} aria-invalid={!!errors.name} placeholder="e.g. Kundan Bridal Necklace Set" />
      {#if errors.name}<span class="field-error">{errors.name}</span>{/if}
      {#if errors.slug}<span class="field-error">This name is already used by another product — change it slightly.</span>{/if}
    </div>
    <div class="field">
      <label for="p-sku">SKU / design code <i>*</i></label>
      <input id="p-sku" name="sku" required value={v.sku ?? ''} aria-invalid={!!errors.sku} style="text-transform: uppercase" placeholder="MJ-BR-001" />
      <span class="hint">One SKU for all colours of this design.</span>
      {#if errors.sku}<span class="field-error">{errors.sku}</span>{/if}
    </div>
    <div class="field">
      <label for="p-cat">Category</label>
      <select id="p-cat" name="category_id">
        <option value="">— Choose category —</option>
        {#each categories as c}<option value={c.id} selected={v.category_id === c.id}>{c.name}</option>{/each}
      </select>
    </div>
    <div class="field wide">
      <label for="p-desc">Description</label>
      <textarea id="p-desc" name="description" rows="3" placeholder="Short description buyers see on the product page">{v.description ?? ''}</textarea>
    </div>
  </div>
</section>

<!-- 2 · Colours + photos (new design only) -->
{#if withPhotos}
  <section class="sec">
    <h3>Colours &amp; photos</h3>
    <p class="note">Each colour gets its own photos, price and stock. Same SKU for all.</p>
    {#each rows as r, i (r.id)}
      <div class="colour">
        <div class="chead">
          <span class="dot" style:background={hexOk(r.hex) ? r.hex : 'transparent'} class:none={!hexOk(r.hex)}></span>
          <b>{r.name || `Colour ${i + 1}`}</b>
          <button type="button" class="rm" onclick={() => removeRow(r.id)} aria-label="Remove this colour">Remove</button>
        </div>
        <div class="grid2">
          <div class="field">
            <label for={`cn-${r.id}`}>Colour name <i>*</i></label>
            <input id={`cn-${r.id}`} name="col_name" bind:value={r.name} maxlength="60" placeholder="e.g. Ruby Red" />
          </div>
          <div class="field">
            <label for={`ch-${r.id}`}>Colour code (optional)</label>
            <div class="hx">
              <input id={`ch-${r.id}`} name="col_hex" bind:value={r.hex} maxlength="7" placeholder="#9B111E" />
              <input type="color" aria-label="Pick colour" value={hexOk(r.hex) ? r.hex : '#9B111E'} oninput={(e) => (r.hex = e.currentTarget.value.toUpperCase())} />
            </div>
          </div>
          <div class="field">
            <label for={`cp-${r.id}`}>Wholesale price</label>
            <input id={`cp-${r.id}`} name="col_price" bind:value={r.price} type="number" inputmode="decimal" step="0.01" min="0" placeholder="Empty = design price" />
            {#if shown(r.price)}<span class="hint">{shown(r.price)}</span>{/if}
          </div>
          <div class="field">
            <label for={`cq-${r.id}`}>Stock (pieces)</label>
            <input id={`cq-${r.id}`} name="col_qty" bind:value={r.qty} type="number" inputmode="numeric" min="0" placeholder="0" />
          </div>
          <div class="field wide">
            <label class="drop">
              <input name={`col_photos_${i}`} type="file" multiple accept="image/jpeg,image/png,image/webp,image/avif" use:compressImages />
              <span>📷 Photos of {r.name || 'this colour'} (gallery or camera)</span>
            </label>
          </div>
        </div>
      </div>
    {/each}
    {#if errors.colours}<div class="alert alert--error">{errors.colours}</div>{/if}
    <button type="button" class="btn btn--outline add" onclick={addRow}>+ Add colour</button>
    {#if !rows.length}
      <div class="plain">
        <label class="drop">
          <input name="images" type="file" multiple accept="image/jpeg,image/png,image/webp,image/avif" use:compressImages />
          <span>📷 Or add photos without colours</span>
        </label>
      </div>
    {/if}
  </section>
{/if}

<!-- 3 · Price -->
<section class="sec">
  <h3>Wholesale price</h3>
  <div class="grid2">
    <div class="field">
      <label for="p-price">Price per piece / set</label>
      <input id="p-price" name="price" type="number" inputmode="decimal" step="0.01" min="0" bind:value={priceTyped} placeholder="Price before GST" aria-invalid={!!errors.price} />
      <span class="hint">{shown(priceTyped) || 'Enter the price before GST. GST is added automatically.'}</span>
      {#if errors.price}<span class="field-error">{errors.price}</span>{/if}
    </div>
    <div class="field">
      <label for="p-cur">Currency</label>
      <input id="p-cur" name="currency" maxlength="3" value={v.currency ?? 'INR'} style="text-transform: uppercase" aria-invalid={!!errors.currency} />
      {#if errors.currency}<span class="field-error">{errors.currency}</span>{/if}
    </div>
    <div class="field wide">
      <label for="p-note">Price note (optional)</label>
      <input id="p-note" name="price_note" value={v.price_note ?? ''} placeholder="e.g. per set, excluding GST and shipping" />
    </div>
  </div>
</section>

<!-- 4 · What buyers see -->
<section class="sec">
  <h3>Product page</h3>
  <div class="grid2">
    <div class="field">
      <label for="p-material">Material</label>
      <input id="p-material" name="material" value={v.material ?? ''} placeholder="Brass / Copper alloy" />
    </div>
    <div class="field">
      <label for="p-sizes">Sizes (optional)</label>
      <input id="p-sizes" name="sizes" value={list(v.sizes)} placeholder="2.4, 2.6, 2.8 or Free size" aria-invalid={!!errors.sizes} />
      <span class="hint">Separate with commas.</span>
      {#if errors.sizes}<span class="field-error">{errors.sizes}</span>{/if}
    </div>
  </div>
</section>

<!-- 5 · Stock (when there are no colours) -->
{#if !withPhotos || !rows.length}
  <section class="sec">
    <h3>Stock</h3>
    <div class="grid2">
      <div class="field">
        <label for="p-stock">Availability</label>
        <select id="p-stock" name="stock_status">
          {#each Object.entries(STOCK_LABELS) as [k, label]}<option value={k} selected={(v.stock_status ?? 'in_stock') === k}>{label}</option>{/each}
        </select>
      </div>
      <div class="field">
        <label for="p-qty">Quantity (optional)</label>
        <input id="p-qty" name="stock_quantity" type="number" inputmode="numeric" min="0" value={v.stock_quantity ?? ''} aria-invalid={!!errors.stock_quantity} />
        {#if errors.stock_quantity}<span class="field-error">{errors.stock_quantity}</span>{/if}
      </div>
    </div>
    {#if !withPhotos}<p class="note after">With colours, stock is kept per colour in <b>Colour variants</b> above.</p>{/if}
  </section>
{/if}

<!-- 6 · Publish -->
<section class="sec last">
  <label class="tg"><input type="checkbox" name="is_published" checked={flag('is_published', true)} /><span><b>Published</b><small>Visible on the website. Untick to keep it as a draft.</small></span></label>
</section>

<!-- Not shown (kept simple). Hidden inputs keep existing values when a product is saved. -->
<input type="hidden" name="slug" value={slug} />
<input type="hidden" name="sort_order" value={v.sort_order ?? 0} />
{#each ['finish', 'stone', 'weight', 'dimensions', 'set_includes', 'meta_title', 'meta_description'] as k}
  <input type="hidden" name={k} value={v[k] ?? ''} />
{/each}
{#each v.collections ?? [] as c}<input type="hidden" name="collections" value={c} />{/each}
{#each ['is_featured', 'is_new_arrival', 'is_bestseller'] as k}
  {#if flag(k)}<input type="hidden" name={k} value="on" />{/if}
{/each}

<style>
  .sec {
    padding: 30px 0 8px;
    border-top: 1px solid var(--charcoal-08);
  }
  .sec:first-of-type {
    padding-top: 0;
    border-top: 0;
  }
  .sec.last {
    padding-bottom: 0;
  }
  h3 {
    margin: 0 0 18px;
    font-family: var(--font-display);
    font-size: 1.35rem;
    font-weight: 600;
    color: var(--burgundy);
  }
  .grid2 {
    display: grid;
    gap: 20px;
  }
  @media (min-width: 700px) {
    .grid2 {
      grid-template-columns: 1fr 1fr;
      gap: 22px 24px;
    }
  }
  .wide {
    grid-column: 1 / -1;
  }
  .field {
    display: grid;
    gap: 8px;
    align-content: start;
  }
  .field label {
    font-size: 0.8rem;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--charcoal);
  }
  .field label i {
    color: var(--burgundy);
    font-style: normal;
  }
  .hint {
    font-size: 0.8rem;
    color: var(--muted);
  }
  .note {
    margin: -6px 0 18px;
    font-size: 0.88rem;
    color: var(--muted);
  }
  .note.after {
    margin: 14px 0 0;
  }
  .colour {
    margin-bottom: 18px;
    padding: 18px;
    background: var(--ivory);
    border: 1px solid var(--burgundy-15);
  }
  .chead {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 16px;
  }
  .chead b {
    flex: 1;
    font-size: 1rem;
  }
  .dot {
    width: 24px;
    height: 24px;
    border-radius: 50%;
    border: 1px solid var(--charcoal-15);
  }
  .dot.none {
    background: repeating-linear-gradient(45deg, var(--white), var(--white) 4px, var(--ivory) 4px, var(--ivory) 8px) !important;
  }
  .rm {
    border: 0;
    background: none;
    color: var(--burgundy);
    font: inherit;
    font-size: 0.82rem;
    text-decoration: underline;
    cursor: pointer;
  }
  .hx {
    display: flex;
    gap: 8px;
  }
  .hx input[type='color'] {
    width: 52px;
    min-height: 48px;
    padding: 3px;
    cursor: pointer;
  }
  .drop {
    position: relative;
    display: flex !important;
    align-items: center;
    justify-content: center;
    min-height: 58px;
    padding: 8px 12px;
    border: 1.5px dashed var(--burgundy-30);
    background: var(--white);
    color: var(--burgundy) !important;
    font-size: 0.86rem !important;
    letter-spacing: 0 !important;
    text-transform: none !important;
    text-align: center;
    cursor: pointer;
  }
  .drop input {
    position: absolute;
    inset: 0;
    opacity: 0;
    cursor: pointer;
  }
  .add {
    width: 100%;
  }
  .plain {
    margin-top: 14px;
  }
  .tg {
    display: flex;
    align-items: flex-start;
    gap: 14px;
    padding: 16px 18px;
    background: var(--ivory);
    border: 1px solid var(--burgundy-15);
    cursor: pointer;
  }
  .tg input {
    width: 22px;
    height: 22px;
    margin-top: 2px;
    accent-color: var(--burgundy);
    flex: none;
  }
  .tg span {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .tg small {
    color: var(--muted);
    font-size: 0.82rem;
  }
</style>
