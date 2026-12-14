<script lang="ts">
  import { enhance } from '$app/forms';
  import { compressImages } from '$lib/compress';
  import { STOCK_LABELS } from '$lib/format';
  import type { Price, Product, ProductImage, ProductVariant, StockMovement, StockStatus } from '$lib/types';

  /**
   * ONE design = ONE common SKU = many colours. Every colour has its own price, stock,
   * photos, order and active flag. Editing one colour never touches another.
   */
  let {
    product,
    prices,
    costs = [],
    movements,
    form,
    threshold = 10,
    ready = true
  }: {
    product: Product;
    prices: Price[];
    costs?: { variant_id: string; cost_price: number }[];
    movements: StockMovement[];
    form: Record<string, any> | null;
    threshold?: number;
    ready?: boolean;
  } = $props();

  const variants = $derived<ProductVariant[]>(product.variants ?? []);
  const base = $derived(prices.find((x) => x.variant_id === null) ?? null);
  const priceOf = (id: string) => prices.find((x) => x.variant_id === id) ?? null;
  const costOf = (id: string) => costs.find((x) => x.variant_id === id)?.cost_price ?? null;
  /** Profit on one piece and margin %, when both the selling price and the cost are known. */
  const marginOf = (sell: number | null, cost: number | null) => {
    if (sell === null || cost === null || !(sell > 0)) return null;
    const profit = Math.round((sell - cost) * 100) / 100;
    return { profit, pct: Math.round((profit / sell) * 1000) / 10 };
  };
  const imgsOf = (id: string): ProductImage[] => (product.images ?? []).filter((i) => i.variant_id === id);
  const movesOf = (id: string) => movements.filter((m) => m.variant_id === id).slice(0, 8);
  const status = (v: ProductVariant): StockStatus =>
    v.stock_quantity == null ? v.stock_status : v.stock_quantity === 0 ? 'out_of_stock' : v.stock_quantity <= threshold ? 'low_stock' : 'in_stock';
  const total = $derived(variants.reduce((t, v) => t + (v.stock_quantity ?? 0), 0));
  const REASONS = ['Stock received', 'Sold on WhatsApp', 'Order cancelled / returned', 'Damaged or lost', 'Stock count correction', 'Other'];

  let opened = $state<Record<string, boolean>>({});
  let busy = $state('');
  const keep = () => async ({ update }: { update: (o?: { reset?: boolean }) => Promise<void> }) => update({ reset: false });
  const say = (id: string) => (form && form.variantId === id ? form : null);
  const pickHex = (e: Event) => {
    const t = (e.currentTarget as HTMLElement).closest('.hexrow')?.querySelector<HTMLInputElement>('input[name=colour_hex]');
    if (t) t.value = (e.currentTarget as HTMLInputElement).value.toUpperCase();
  };
  const hexOk = (h: string | null | undefined) => !!h && /^#[0-9A-Fa-f]{6}$/.test(h);
  const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
</script>

<section class="card cv">
  <div class="head">
    <h2>Colour variants</h2>
    <span class="muted small">{variants.length} colour{variants.length === 1 ? '' : 's'} · total stock {total} · SKU <b>{product.sku}</b> for all</span>
  </div>
  <p class="muted small">Every colour has the same SKU. Each one has its own photos, price and stock.</p>
  {#if !ready}
    <div class="alert alert--error">Colours need the latest database update. Run <b>supabase/setup/run-this-now.sql</b> in Supabase once, then reload.</div>
  {/if}
  {#if form?.message && !form.variantId}<div class="alert alert--error">{form.message}</div>{/if}
  {#if form?.variantSaved && !form.variantId}<div class="alert alert--success">Colour saved.</div>{/if}
  {#if form?.variantDeleted}<div class="alert alert--success">Colour deleted.</div>{/if}

  {#each variants as v, i (v.id)}
    {@const p = priceOf(v.id)}
    {@const imgs = imgsOf(v.id)}
    {@const st = status(v)}
    {@const m = say(v.id)}
    <details class="colour" class:off={v.is_active === false} open={opened[v.id]} ontoggle={(e) => (opened[v.id] = (e.currentTarget as HTMLDetailsElement).open)}>
      <summary>
        <span class="sw" style:background={hexOk(v.colour_hex) ? v.colour_hex : 'transparent'} class:none={!hexOk(v.colour_hex)}></span>
        <span class="nm"><b>{v.name}</b><small>SKU {product.sku}</small></span>
        <span class="meta">
          <span>{p ? `${p.currency} ${p.price}` : base ? `${base.currency} ${base.price}` : 'No price'}</span>
          <span class="badge" class:badge--solid={st === 'in_stock'} class:badge--dark={st === 'out_of_stock'}>{STOCK_LABELS[st]}{v.stock_quantity != null ? ` · ${v.stock_quantity}` : ''}</span>
          <span>{imgs.length} photo{imgs.length === 1 ? '' : 's'}</span>
          {#if v.is_active === false}<span class="badge badge--muted">Hidden</span>{/if}
        </span>
      </summary>

      <div class="body">
        {#if m?.message}<div class="alert alert--error">{m.message}</div>{/if}
        {#if m?.variantSaved}<div class="alert alert--success">Saved.</div>{/if}
        {#if m?.stockSaved}<div class="alert alert--success">Stock updated.</div>{/if}

        <!-- 1. details + price -->
        <form method="POST" action="?/updateVariant" use:enhance={keep} class="blk">
          <h3>Details &amp; price</h3>
          <input type="hidden" name="variant_id" value={v.id} />
          <div class="form-grid form-grid--2">
            <div class="field"><label for={`n-${v.id}`}>Colour name *</label><input id={`n-${v.id}`} name="name" value={v.name} required maxlength="60" /></div>
            <div class="field hexrow">
              <label for={`h-${v.id}`}>Colour code (optional)</label>
              <div class="hx"><input id={`h-${v.id}`} name="colour_hex" value={v.colour_hex ?? ''} placeholder="#9B111E" maxlength="7" /><input type="color" aria-label="Pick colour" value={hexOk(v.colour_hex) ? v.colour_hex : '#9B111E'} oninput={pickHex} /></div>
            </div>
            <div class="field"><label for={`p-${v.id}`}>Wholesale price</label><input id={`p-${v.id}`} name="price" type="number" inputmode="decimal" step="0.01" min="0" value={p?.price ?? ''} placeholder={base ? `Empty = ${base.price}` : 'Price'} /></div>
            <div class="field"><label for={`cost-${v.id}`}>Cost price <small>(admin only)</small></label><input id={`cost-${v.id}`} name="cost_price" type="number" inputmode="decimal" step="0.01" min="0" value={costOf(v.id) ?? ''} placeholder="Your cost" /></div>
            {#if marginOf(p ? Number(p.price) : base ? Number(base.price) : null, costOf(v.id) === null ? null : Number(costOf(v.id)))}
            {@const mg = marginOf(p ? Number(p.price) : base ? Number(base.price) : null, Number(costOf(v.id)))!}<p class="span-2 margin" class:loss={mg.profit < 0}>Profit per piece: ₹{mg.profit.toLocaleString('en-IN')} ({mg.pct}%)</p>
            {/if}
            <div class="field"><label for={`c-${v.id}`}>Currency</label><input id={`c-${v.id}`} name="currency" maxlength="3" value={p?.currency ?? base?.currency ?? 'INR'} style="text-transform: uppercase" /></div>
            <div class="field"><label for={`m-${v.id}`}>Material (optional)</label><input id={`m-${v.id}`} name="material" value={v.material ?? ''} /></div>
            <div class="field"><label for={`s-${v.id}`}>Size (optional)</label><input id={`s-${v.id}`} name="size" value={v.size ?? ''} /></div>
            <div class="field span-2"><label for={`d-${v.id}`}>Note for this colour (optional)</label><textarea id={`d-${v.id}`} name="description" rows="2">{v.description ?? ''}</textarea></div>
          </div>
          <label class="checkbox"><input type="checkbox" name="is_active" checked={v.is_active !== false} /> Show this colour on the website</label>
          <button class="btn btn--sm" type="submit">Save this colour</button>
        </form>

        <!-- 2. stock -->
        <div class="blk">
          <h3>Stock <small>now: <b>{v.stock_quantity ?? '—'}</b> · alert at {threshold} or less</small></h3>
          <form method="POST" action="?/adjustStock" use:enhance={() => async ({ update }) => update({ reset: true })} class="stk">
            <input type="hidden" name="variant_id" value={v.id} />
            <select name="type" aria-label="Action"><option value="add">Add stock</option><option value="remove">Remove stock</option><option value="set">Set exact stock</option></select>
            <input name="qty" type="number" inputmode="numeric" min="0" required placeholder="Qty" aria-label="Quantity" />
            <select name="reason" aria-label="Reason">{#each REASONS as r}<option value={r}>{r}</option>{/each}</select>
            <input name="reference" maxlength="80" placeholder="Order / enquiry no. (optional)" aria-label="Reference" />
            <button class="btn btn--sm" type="submit">Update stock</button>
          </form>
          {#if movesOf(v.id).length}
            <ul class="hist">
              {#each movesOf(v.id) as h (h.id)}
                <li><span>{when(h.created_at)}</span><b class:neg={h.new_stock < h.previous_stock}>{h.movement_type === 'set' || h.movement_type === 'initial' ? `Set ${h.new_stock}` : h.movement_type === 'add' ? `+${h.quantity}` : `−${h.quantity}`}</b><span>{h.previous_stock} → {h.new_stock}</span><span class="muted">{h.reason}{h.reference_id ? ` · ${h.reference_id}` : ''}</span></li>
              {/each}
            </ul>
          {/if}
        </div>

        <!-- 3. photos of THIS colour -->
        <div class="blk">
          <h3>Photos of {v.name}</h3>
          {#if m?.imageMessage}<div class="alert alert--error">{m.imageMessage}</div>{/if}
          {#if imgs.length}
            <div class="imgs">
              {#each imgs as img, k (img.id)}
                <div class="img">
                  <img src={img.url} alt={img.alt ?? v.name} loading="lazy" width="96" height="120" />
                  {#if k === 0}<span class="badge badge--solid cover">Primary</span>{/if}
                  <div class="acts">
                    {#if k > 0}<form method="POST" action="?/coverImage" use:enhance={keep}><input type="hidden" name="image_id" value={img.id} /><button type="submit">Primary</button></form>{/if}
                    {#if k > 0}<form method="POST" action="?/moveImage" use:enhance={keep}><input type="hidden" name="image_id" value={img.id} /><input type="hidden" name="dir" value="up" /><button type="submit" aria-label="Move earlier">◀</button></form>{/if}
                    {#if k < imgs.length - 1}<form method="POST" action="?/moveImage" use:enhance={keep}><input type="hidden" name="image_id" value={img.id} /><input type="hidden" name="dir" value="down" /><button type="submit" aria-label="Move later">▶</button></form>{/if}
                    <form method="POST" action="?/deleteImage" use:enhance={({ cancel }) => { if (!confirm('Delete this photo?')) cancel(); return keep(); }}><input type="hidden" name="image_id" value={img.id} /><button type="submit">Delete</button></form>
                  </div>
                </div>
              {/each}
            </div>
          {:else}<p class="muted small">No photos yet — visitors will see the shared design photos for this colour.</p>{/if}
          <form
            method="POST"
            action="?/uploadVariantImages"
            enctype="multipart/form-data"
            use:enhance={() => {
              busy = v.id;
              return async ({ update }) => {
                await update({ reset: true });
                busy = '';
              };
            }}
          >
            <input type="hidden" name="variant_id" value={v.id} />
            <label class="drop"><input name="images" type="file" multiple accept="image/jpeg,image/png,image/webp,image/avif" use:compressImages /><span>Drop photos here or tap to choose (JPG, PNG, WebP)</span></label>
            <button class="btn btn--sm" type="submit" disabled={busy === v.id}>{busy === v.id ? 'Uploading…' : `Upload ${v.name} photos`}</button>
          </form>
        </div>

        <!-- 4. order + delete -->
        <div class="row">
          <form method="POST" action="?/moveVariant" use:enhance={keep}><input type="hidden" name="variant_id" value={v.id} /><input type="hidden" name="dir" value="up" /><button class="btn btn--sm btn--outline" type="submit" disabled={i === 0}>▲ Earlier</button></form>
          <form method="POST" action="?/moveVariant" use:enhance={keep}><input type="hidden" name="variant_id" value={v.id} /><input type="hidden" name="dir" value="down" /><button class="btn btn--sm btn--outline" type="submit" disabled={i === variants.length - 1}>▼ Later</button></form>
          <form method="POST" action="?/deleteVariant" use:enhance={({ cancel }) => { if (!confirm(`Delete the colour “${v.name}” with its photos? Its stock history is kept.`)) cancel(); }}>
            <input type="hidden" name="variant_id" value={v.id} /><button class="btn btn--sm btn--danger" type="submit">Delete colour</button>
          </form>
        </div>
      </div>
    </details>
  {:else}
    <p class="muted">No colours yet. Add the first colour below — each colour gets its own photos, price and stock.</p>
  {/each}

  <!-- add a colour -->
  <form method="POST" action="?/addVariant" use:enhance={() => async ({ update }) => update({ reset: true })} class="add">
    <h3>+ Add colour</h3>
    <div class="form-grid form-grid--2">
      <div class="field"><label for="nv-name">Colour name *</label><input id="nv-name" name="name" required maxlength="60" placeholder="e.g. Ruby Red" value={form?.variantValues?.name ?? ''} />{#if form?.variantErrors?.name}<span class="field-error">{form.variantErrors.name}</span>{/if}</div>
      <div class="field hexrow"><label for="nv-hex">Colour code (optional)</label><div class="hx"><input id="nv-hex" name="colour_hex" placeholder="#9B111E" maxlength="7" /><input type="color" aria-label="Pick colour" value="#9B111E" oninput={pickHex} /></div>{#if form?.variantErrors?.colour_hex}<span class="field-error">{form.variantErrors.colour_hex}</span>{/if}</div>
      <div class="field"><label for="nv-price">Wholesale price</label><input id="nv-price" name="price" type="number" inputmode="decimal" step="0.01" min="0" placeholder={base ? `Empty = ${base.price}` : 'Price'} /></div>
      <div class="field"><label for="nv-cost">Cost price <small>(admin only)</small></label><input id="nv-cost" name="cost_price" type="number" inputmode="decimal" step="0.01" min="0" placeholder="Your cost" /></div>
      <div class="field"><label for="nv-qty">Opening stock</label><input id="nv-qty" name="stock_quantity" type="number" inputmode="numeric" min="0" placeholder="0" />{#if form?.variantErrors?.stock_quantity}<span class="field-error">{form.variantErrors.stock_quantity}</span>{/if}</div>
    </div>
    <input type="hidden" name="currency" value={base?.currency ?? 'INR'} />
    <button class="btn" type="submit">Add colour</button>
    <span class="hint">Add its photos right after — open the colour and upload.</span>
  </form>
</section>

<style>
  .cv .head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 6px 14px;
  }
  .cv h2 {
    margin: 0;
    font-size: 1.4rem;
  }
  .small {
    font-size: 0.85rem;
    margin: 4px 0 12px;
  }
  .colour {
    margin-bottom: 10px;
    border: 1px solid var(--burgundy-15);
    background: var(--white);
  }
  .colour.off {
    opacity: 0.75;
  }
  summary {
    display: grid;
    grid-template-columns: 26px minmax(0, 1fr);
    gap: 4px 12px;
    align-items: center;
    padding: 12px 14px;
    cursor: pointer;
    list-style: none;
  }
  summary::-webkit-details-marker {
    display: none;
  }
  .sw {
    width: 26px;
    height: 26px;
    border-radius: 50%;
    border: 1px solid var(--charcoal-15);
    grid-row: span 2;
  }
  .sw.none {
    background: repeating-linear-gradient(45deg, var(--ivory), var(--ivory) 4px, var(--white) 4px, var(--white) 8px) !important;
  }
  .nm {
    display: flex;
    gap: 8px;
    align-items: baseline;
    flex-wrap: wrap;
  }
  .nm small {
    color: var(--muted);
  }
  .meta {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
    align-items: center;
    font-size: 0.85rem;
    color: var(--charcoal-70);
  }
  .body {
    padding: 4px 14px 16px;
    border-top: 1px solid var(--charcoal-08);
  }
  .blk {
    display: grid;
    gap: 10px;
    padding: 14px 0;
    border-bottom: 1px solid var(--charcoal-08);
  }
  .blk h3 {
    margin: 0;
    font-family: var(--font-body);
    font-size: 0.78rem;
    font-weight: 700;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--burgundy);
  }
  .blk h3 small {
    font-weight: 500;
    letter-spacing: 0.02em;
    text-transform: none;
    color: var(--muted);
  }
  .hx {
    display: flex;
    gap: 6px;
  }
  .hx input[type='color'] {
    width: 48px;
    min-height: 48px;
    padding: 2px;
    cursor: pointer;
  }
  .stk {
    display: grid;
    grid-template-columns: 1fr 90px 1fr;
    gap: 6px;
  }
  .stk input[name='reference'],
  .stk button {
    grid-column: 1 / -1;
  }
  .stk select,
  .stk input {
    min-height: 44px;
  }
  .hist {
    list-style: none;
    margin: 0;
    padding: 0;
    font-size: 0.82rem;
  }
  .hist li {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 10px;
    padding: 5px 0;
    border-bottom: 1px dashed var(--charcoal-08);
  }
  .hist b {
    color: #2f6b3a;
  }
  .hist b.neg {
    color: var(--burgundy);
  }
  .imgs {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
    gap: 8px;
  }
  .img {
    position: relative;
    border: 1px solid var(--charcoal-08);
    background: var(--white);
  }
  .img > img {
    width: 100%;
    aspect-ratio: 4 / 5;
    object-fit: cover;
    display: block;
  }
  .cover {
    position: absolute;
    top: 4px;
    left: 4px;
  }
  .acts {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 2px;
    padding: 4px;
  }
  .acts button {
    min-height: 28px;
    padding: 2px 5px;
    border: 0;
    background: none;
    color: var(--burgundy);
    font: inherit;
    font-size: 0.74rem;
    cursor: pointer;
  }
  .drop {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 60px;
    margin-bottom: 8px;
    border: 1.5px dashed var(--burgundy-30);
    background: var(--ivory);
    color: var(--burgundy);
    font-weight: 600;
    font-size: 0.88rem;
    text-align: center;
    padding: 6px 10px;
  }
  .drop input {
    position: absolute;
    inset: 0;
    opacity: 0;
    cursor: pointer;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    padding-top: 14px;
  }
  .add {
    display: grid;
    gap: 10px;
    margin-top: 14px;
    padding: 16px;
    background: var(--ivory);
    border: 1px solid var(--burgundy-15);
  }
  .add h3 {
    margin: 0;
    font-family: var(--font-body);
    font-size: 0.85rem;
    font-weight: 700;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--burgundy);
  }
  @media (max-width: 759px) {
    .stk {
      grid-template-columns: 1fr 80px;
    }
    .stk select[name='reason'] {
      grid-column: 1 / -1;
    }
  }
  .margin { margin: 0; font-size: 0.85rem; font-weight: 600; color: #1d6b3a; }
  .margin.loss { color: #8b1938; }
</style>
