<script lang="ts">
  import { enhance } from '$app/forms';
  import { compressImages } from '$lib/compress';
  import { STOCK_LABELS } from '$lib/format';
  import { effect, entryLabel, entryValue, isBillMove, isCount, parseFix } from '$lib/stockEdit';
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
  const imgsOf = (id: string): ProductImage[] => (product.images ?? []).filter((i) => i.variant_id === id);
  const movesOf = (id: string) => movements.filter((m) => m.variant_id === id && !parseFix(m.reference_id)).slice(0, 8);
  const status = (v: ProductVariant): StockStatus =>
    v.stock_quantity == null ? v.stock_status : v.stock_quantity === 0 ? 'out_of_stock' : v.stock_quantity <= threshold ? 'low_stock' : 'in_stock';
  const total = $derived(variants.reduce((t, v) => t + (v.stock_quantity ?? 0), 0));
  const REASONS = ['Stock received', 'Sold on WhatsApp', 'Order cancelled / returned', 'Damaged or lost', 'Stock count correction', 'Other'];
  /** The newest fix of an entry (its edited number, or null when deleted). Fix lines themselves are not listed. */
  const fixOf = (h: StockMovement) => movements.map((x) => parseFix(x.reference_id)).find((f) => f?.id === h.id) ?? null;
  let editing = $state('');

  let opened = $state<Record<string, boolean>>({});
  let busy = $state('');
  const keep = () => async ({ update }: { update: (o?: { reset?: boolean }) => Promise<void> }) => update({ reset: false });
  const say = (id: string) => (form && form.variantId === id ? form : null);
  const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
</script>

<section class="card cv">
  <div class="head">
    <h2>Colour variants</h2>
    <span class="muted small">{variants.length} colour{variants.length === 1 ? '' : 's'} · total stock {total} · SKU <b>{product.sku}</b> for all</span>
  </div>
  <p class="muted small">Every colour has the same SKU. Each one has its own photos, selling price, cost price and stock.</p>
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
        <span class="nm"><b>{v.name}</b><small>SKU {product.sku}</small></span>
        <span class="meta">
          <span>{p ? `₹${Number(p.price).toLocaleString('en-IN')}` : base ? `₹${Number(base.price).toLocaleString('en-IN')}` : 'No price'}</span>
          <span class="badge" class:badge--solid={st === 'in_stock'} class:badge--dark={st === 'out_of_stock'}>{STOCK_LABELS[st]}{v.stock_quantity != null ? ` · ${v.stock_quantity}` : ''}</span>
          <span>{imgs.length} photo{imgs.length === 1 ? '' : 's'}</span>
          {#if v.is_active === false}<span class="badge badge--muted">Hidden</span>{/if}
        </span>
      </summary>

      <div class="body">
        {#if m?.message}<div class="alert alert--error">{m.message}</div>{/if}
        {#if m?.variantSaved}<div class="alert alert--success">Saved.</div>{/if}
        {#if m?.stockSaved}<div class="alert alert--success">{m.stockEdited === 'deleted' ? 'Entry deleted — stock adjusted.' : m.stockEdited ? 'Entry changed — stock adjusted.' : 'Stock updated.'}</div>{/if}

        <!-- 1. details + price -->
        <form method="POST" action="?/updateVariant" use:enhance={keep} class="blk">
          <h3>Details &amp; price</h3>
          <input type="hidden" name="variant_id" value={v.id} />
          <div class="form-grid form-grid--2">
            <div class="field"><label for={`n-${v.id}`}>Colour name *</label><input id={`n-${v.id}`} name="name" value={v.name} required maxlength="60" /></div>
            <div class="field"><label for={`p-${v.id}`}>Selling price (₹)</label><input id={`p-${v.id}`} name="price" type="number" inputmode="decimal" step="0.01" min="0" value={p?.price ?? ''} placeholder={base ? `Empty = ₹${base.price}` : 'Price on website'} /></div>
            <div class="field"><label for={`cost-${v.id}`}>Cost price (₹)</label><input id={`cost-${v.id}`} name="cost_price" type="number" inputmode="decimal" step="0.01" min="0" value={costOf(v.id) ?? ''} placeholder="Your cost" /></div>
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
          <!-- Wrong number entered? Write the right one. -->
          <form method="POST" action="?/adjustStock" use:enhance={() => async ({ update }) => update({ reset: true })} class="fix">
            <input type="hidden" name="variant_id" value={v.id} />
            <input type="hidden" name="type" value="set" />
            <input type="hidden" name="reason" value="Stock count correction" />
            <label for={`fix-${v.id}`}>✏️ Wrong stock? Right number:</label>
            <input id={`fix-${v.id}`} name="qty" type="number" inputmode="numeric" min="0" required placeholder={String(v.stock_quantity ?? 0)} />
            <button class="btn btn--sm" type="submit">Correct stock</button>
          </form>
          <p class="sub">Stock in / out</p>
          <form method="POST" action="?/adjustStock" use:enhance={() => async ({ update }) => update({ reset: true })} class="stk">
            <input type="hidden" name="variant_id" value={v.id} />
            <select name="type" aria-label="Action"><option value="add">Add stock</option><option value="remove">Remove stock</option></select>
            <input name="qty" type="number" inputmode="numeric" min="0" required placeholder="Qty" aria-label="Quantity" />
            <select name="reason" aria-label="Reason">{#each REASONS as r}<option value={r}>{r}</option>{/each}</select>
            <input name="reference" maxlength="80" placeholder="Order / enquiry no. (optional)" aria-label="Reference" />
            <button class="btn btn--sm" type="submit">Update stock</button>
          </form>
          {#if movesOf(v.id).length}
            <p class="sub">History <small>· tap an entry to change or delete it</small></p>
            <ul class="hist">
              {#each movesOf(v.id) as h (h.id)}
                {@const fx = fixOf(h)}
                {@const bill = isBillMove(h)}
                {@const now = fx ? fx.value : entryValue(h)}
                <li>
                  <details class="hrow" class:gone={now === null} open={editing === h.id} ontoggle={(e) => { if ((e.currentTarget as HTMLDetailsElement).open) editing = h.id; else if (editing === h.id) editing = ''; }}>
                    <summary class:nobtn={bill}>
                      <span>{when(h.created_at)}</span>
                      {#if fx}<s>{entryLabel(h, entryValue(h))}</s>{/if}
                      {#if now === null}<b class="neg">Deleted</b>{:else}<b class:neg={effect(h, now) < 0}>{h.movement_type === 'initial' || /^opening/i.test(h.reason) ? `Opening ${now}` : entryLabel(h, now)}</b>{/if}
                      <span class="muted">{h.reason}{h.reference_id && !bill ? ` · ${h.reference_id}` : ''}{fx && now !== null ? ' · edited' : ''}</span>
                      {#if !bill}<span class="pen" aria-hidden="true">✎</span>{/if}
                    </summary>
                    {#if bill}
                      <p class="note">This came from a credit bill / goods return. To change it, cancel that bill or return.</p>
                    {:else if editing === h.id}
                      <div class="ed">
                        <form method="POST" action="?/editStock" use:enhance={() => async ({ update, result }) => { await update({ reset: false }); if (result.type === 'success') editing = ''; }}>
                          <input type="hidden" name="variant_id" value={v.id} /><input type="hidden" name="movement_id" value={h.id} />
                          <label>
                            {isCount(h) ? 'Correct number (pieces in stock)' : h.movement_type === 'remove' ? 'Pieces removed' : 'Pieces added'}
                            <input name="qty" type="number" inputmode="numeric" min={isCount(h) ? 0 : 1} required value={now ?? ''} />
                          </label>
                          <button class="btn btn--sm" type="submit">Save</button>
                        </form>
                        {#if now !== null}
                          <form method="POST" action="?/editStock" use:enhance={({ cancel }) => { if (!confirm('Delete this entry? The stock will be adjusted.')) { cancel(); return; } return async ({ update, result }) => { await update({ reset: false }); if (result.type === 'success') editing = ''; }; }}>
                            <input type="hidden" name="variant_id" value={v.id} /><input type="hidden" name="movement_id" value={h.id} /><input type="hidden" name="mode" value="delete" />
                            <button class="del" type="submit">🗑 Delete entry</button>
                          </form>
                        {/if}
                      </div>
                    {/if}
                  </details>
                </li>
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
      <div class="field"><label for="nv-price">Selling price (₹)</label><input id="nv-price" name="price" type="number" inputmode="decimal" step="0.01" min="0" placeholder={base ? `Empty = ₹${base.price}` : 'Price on website'} /></div>
      <div class="field"><label for="nv-cost">Cost price (₹)</label><input id="nv-cost" name="cost_price" type="number" inputmode="decimal" step="0.01" min="0" placeholder="Your cost" /></div>
      <div class="field"><label for="nv-qty">Opening stock</label><input id="nv-qty" name="stock_quantity" type="number" inputmode="numeric" min="0" placeholder="0" />{#if form?.variantErrors?.stock_quantity}<span class="field-error">{form.variantErrors.stock_quantity}</span>{/if}</div>
    </div>
    <input type="hidden" name="currency" value="INR" />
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
    grid-template-columns: minmax(0, 1fr);
    gap: 4px 12px;
    align-items: center;
    padding: 12px 14px;
    cursor: pointer;
    list-style: none;
  }
  summary::-webkit-details-marker {
    display: none;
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
  .fix {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 90px auto;
    gap: 6px;
    align-items: center;
    padding: 8px 10px;
    margin-bottom: 10px;
    border-radius: 10px;
    background: var(--cream, #f8f1e9);
  }
  .fix label {
    font-size: 0.84rem;
    font-weight: 600;
  }
  .fix input {
    min-height: 40px;
  }
  .sub {
    margin: 0 0 6px;
    font-size: 0.78rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--muted);
  }
  .sub small {
    font-weight: 500;
    text-transform: none;
    letter-spacing: 0;
  }
  .hrow summary {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 10px;
    padding: 6px 4px;
    cursor: pointer;
    list-style: none;
    border-radius: 6px;
  }
  .hrow summary::-webkit-details-marker {
    display: none;
  }
  .hrow summary:hover {
    background: var(--cream, #f8f1e9);
  }
  .hrow summary.nobtn {
    cursor: default;
  }
  .hrow[open] summary {
    background: var(--cream, #f8f1e9);
  }
  .hrow.gone summary > span:not(.pen) {
    opacity: 0.6;
  }
  .hrow s {
    color: var(--muted);
  }
  .pen {
    margin-left: auto;
    color: var(--burgundy);
    font-weight: 700;
  }
  .ed {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: flex-end;
    justify-content: space-between;
    padding: 8px 4px 10px;
  }
  .ed form:first-child {
    display: flex;
    gap: 6px;
    align-items: flex-end;
  }
  .ed label {
    display: grid;
    gap: 4px;
    font-size: 0.78rem;
    font-weight: 600;
  }
  .ed input {
    width: 110px;
    min-height: 40px;
  }
  .del {
    border: 0;
    background: none;
    color: #a3122b;
    font-weight: 700;
    cursor: pointer;
    padding: 8px 4px;
  }
  .note {
    margin: 4px 4px 8px;
    font-size: 0.8rem;
    color: var(--muted);
  }
  @media (max-width: 520px) {
    .fix {
      grid-template-columns: minmax(0, 1fr) auto;
    }
    .fix label {
      grid-column: 1 / -1;
    }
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
</style>
