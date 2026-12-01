<script lang="ts">
  import { untrack } from 'svelte';
  import { page } from '$app/state';
  import { replaceState } from '$app/navigation';
  import { env } from '$env/dynamic/public';
  import Seo from '$lib/components/Seo.svelte';
  import Icon from '$lib/components/Icon.svelte';
  import ProductCard from '$lib/components/ProductCard.svelte';
  import JewelleryArt from '$lib/components/home/JewelleryArt.svelte';
  import { imageUrl, srcset } from '$lib/image';
  import { STOCK_LABELS, formatPrice, withGst } from '$lib/format';
  import { waLink } from '$lib/whatsapp';
  import { cart, itemKey } from '$lib/cart.svelte';
  import type { StockStatus } from '$lib/types';

  let { data } = $props();
  const p = $derived(data.product);
  const s = $derived(data.settings);
  const variants = $derived(p.variants ?? []);
  const threshold = $derived(s.low_stock_threshold ?? 10);
  const gst = $derived(s.gst_rate ?? 3);
  const loggedIn = $derived(!!data.user);
  const status = $derived(data.profile?.status);

  let active = $state(0);
  let variantId = $state<string | null>(null);
  let size = $state<string | null>(null);
  let touchX = 0;

  const hexOk = (h: string | null | undefined) => !!h && /^#[0-9A-Fa-f]{6}$/.test(h);
  // Quantity wins when the admin tracks it; otherwise the status they set.
  const vStatus = (v: { stock_quantity?: number | null; stock_status: StockStatus }): StockStatus =>
    v.stock_quantity == null ? v.stock_status : v.stock_quantity === 0 ? 'out_of_stock' : v.stock_quantity <= threshold ? 'low_stock' : 'in_stock';

  // Start on the colour in the link (?variant=ruby-red or an id), else the first colour that is in stock.
  const startColour = () => {
    const wanted = page.url.searchParams.get('variant');
    const list = p.variants ?? [];
    const hit = wanted ? list.find((v) => v.colour_slug === wanted || v.id === wanted) : null;
    return (hit ?? list.find((v) => vStatus(v) !== 'out_of_stock') ?? list[0])?.id ?? null;
  };
  // Set right away (also while rendering on the server), and again when another design is opened.
  variantId = untrack(startColour);
  size = untrack(() => p.sizes?.[0] ?? null);
  $effect.pre(() => {
    p.id;
    untrack(() => {
      variantId = startColour();
      active = 0;
      size = p.sizes?.[0] ?? null;
    });
  });

  function pick(v: { id: string; colour_slug?: string | null }) {
    variantId = v.id;
    active = 0;
    const u = new URL(page.url);
    u.searchParams.set('variant', v.colour_slug || v.id);
    replaceState(u, page.state);
  }

  const variant = $derived(variants.find((v) => v.id === variantId) ?? null);
  // A colour shows its OWN photos, or the design's shared photos. Colours never borrow each other's.
  const images = $derived.by(() => {
    const all = p.images ?? [];
    const own = variantId ? all.filter((i) => i.variant_id === variantId) : [];
    return own.length ? own : all.filter((i) => !i.variant_id);
  });
  const go = (i: number) => (active = (i + images.length) % images.length);

  // Enquiry cart (browser-only list sent on WhatsApp from /cart; never holds prices).
  const inCart = $derived(cart.has(itemKey(p.id, variantId, null, size)));
  function addToCart() {
    if (outOfStock) return;
    cart.add({
      productId: p.id,
      slug: p.slug,
      name: p.name,
      sku: p.sku,
      image: images[0]?.url ?? null,
      variant: variant?.name ?? null,
      variantId,
      color: null,
      size
    });
  }
  const price = $derived(
    (variantId && data.prices.find((x) => x.variant_id === variantId)) || data.prices.find((x) => x.variant_id === null) || null
  );
  const site = $derived((env.PUBLIC_SITE_URL || page.url.origin).replace(/\/$/, ''));
  const productUrl = $derived(`${site}/products/${p.slug}`);
  const sku = $derived(p.sku); // one common SKU for every colour of the design
  const stockStatus = $derived<StockStatus>(variant ? vStatus(variant) : p.stock_status);
  const outOfStock = $derived(stockStatus === 'out_of_stock');
  const stock = $derived(STOCK_LABELS[stockStatus]);

  // Selection summary sent with every enquiry.
  const selection = $derived(
    [variant && `Colour: ${variant.name}`, size && `Size: ${size}`].filter(Boolean).join('\n')
  );
  const chatLink = $derived(
    waLink(
      s.whatsapp_number,
      `Hello Mehfeez Jewels, I am interested in this design for wholesale:\nProduct: ${p.name}\nSKU: ${sku}\n${selection}\nLink: ${productUrl}\nPlease share wholesale price and availability.`
    )
  );
  const videoLink = $derived(
    waLink(
      s.video_call_number,
      `Hello Mehfeez Jewels, I would like to schedule a video call to see this design:\n${p.name} (SKU ${sku})\n${productUrl}`
    )
  );

  /** Minimum order value for every wholesale order (set by the business). */
  const MIN_ORDER = '₹5,000';

  // Structured data deliberately contains NO price (prices are private to approved buyers).
  const ld = $derived({
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: p.name,
    sku: p.sku,
    description: p.meta_description || p.description.slice(0, 300),
    image: images.map((i) => i.url),
    brand: { '@type': 'Brand', name: 'Mehfeez Jewels' },
    category: p.category?.name,
    color: variants.map((v) => v.name).join(', ') || undefined
  });
</script>

<Seo
  title={p.meta_title || `${p.name} (${p.sku}) — Wholesale`}
  description={p.meta_description || p.description || `Wholesale ${p.name} from Mehfeez Jewels. Minimum order ₹5,000, mix designs allowed.`}
  image={images[0]?.url ?? null}
  type="product"
  jsonld={ld}
/>

<section class="pdp">
  <div class="container">
    <nav class="breadcrumbs" aria-label="Breadcrumb">
      <a href="/">Home</a><span>/</span><a href="/collections">All Designs</a>
      {#if p.category}<span>/</span><a href={`/categories/${p.category.slug}`}>{p.category.name}</a>{/if}
    </nav>

    <div class="grid2">
      <!-- Gallery -->
      <div class="gallery">
        <div
          class="main"
          role="region"
          aria-label="Product images"
          ontouchstart={(e) => (touchX = e.touches[0].clientX)}
          ontouchend={(e) => {
            const dx = e.changedTouches[0].clientX - touchX;
            if (images.length > 1 && Math.abs(dx) > 40) go(active + (dx < 0 ? 1 : -1));
          }}
        >
          {#if images.length}
            {#key active}
              <img
                src={imageUrl(images[active].url, 1200)}
                srcset={srcset(images[active].url, [480, 720, 1080, 1440])}
                sizes="(min-width: 1000px) 52vw, 100vw"
                alt={images[active].alt || p.name}
                width="900"
                height="1125"
                fetchpriority={active === 0 ? 'high' : 'auto'}
              />
            {/key}
            {#if images.length > 1}
              <button class="nav prev" type="button" onclick={() => go(active - 1)} aria-label="Previous image"><Icon name="arrow" size={18} /></button>
              <button class="nav next" type="button" onclick={() => go(active + 1)} aria-label="Next image"><Icon name="arrow" size={18} /></button>
              <span class="count">{active + 1} / {images.length}</span>
            {/if}
          {:else}
            <div class="art"><JewelleryArt /><span>Photos coming soon</span></div>
          {/if}
        </div>
        {#if images.length > 1}
          <div class="thumbs" role="tablist" aria-label="Choose image">
            {#each images as img, i (img.id)}
              <button type="button" role="tab" aria-selected={i === active} class:on={i === active} onclick={() => (active = i)} aria-label={`Image ${i + 1}`}>
                <img src={imageUrl(img.url, 200)} alt="" loading="lazy" width="80" height="100" />
              </button>
            {/each}
          </div>
        {/if}
      </div>

      <!-- Info -->
      <div class="info">
        <div class="eyebrow">
          {#if p.category}<span class="cat">{p.category.name}</span>{/if}
          <span class="sku">SKU {sku}</span>
        </div>
        <h1>{p.name}</h1>
        <ul class="facts">
          <li class="stock" class:out={outOfStock}><span class="dot"></span>{stock}</li>
          {#if variant?.material || p.material}<li><Icon name="gem" size={15} stroke={2} /><span class="fl">Material:</span>{variant?.material || p.material}</li>{/if}
          <li><Icon name="boxes" size={15} stroke={2} />Mix designs · Min. {MIN_ORDER}</li>
        </ul>
        {#if p.video_url}
          <a class="video" href={p.video_url} target="_blank" rel="noopener noreferrer"><Icon name="video" size={15} /> Watch product video ↗</a>
        {/if}

        <!-- Price -->
        <div class="pricebox">
          {#if price}
            <span class="pl">Wholesale price</span>
            <span class="amount">{formatPrice(withGst(price.price, gst), price.currency)}</span>
            {#if gst > 0}<span class="pnote">Incl. {gst}% GST (price {formatPrice(price.price, price.currency)} + GST)</span>{/if}
            {#if price.price_note}<span class="pnote">{price.price_note}</span>{/if}
          {:else if loggedIn && status === 'approved'}
            <span class="pl">Wholesale price</span>
            <span class="pmsg">Price on request — chat with us on WhatsApp.</span>
          {:else if loggedIn}
            <span class="pl"><Icon name="lock" size={13} /> Wholesale price</span>
            <span class="pmsg">Prices visible after account approval.</span>
          {:else}
            <span class="pl"><Icon name="lock" size={13} /> Wholesale price</span>
            <a class="btn btn--sm loginbtn" href={`/login?next=${encodeURIComponent(page.url.pathname)}`}><Icon name="lock" size={14} /> Login to see price</a>
          {/if}
        </div>

        <!-- Options -->
        {#if variants.length}
          <div class="opt">
            <span class="ol">Colour <b>{variant?.name}</b></span>
            <div class="swatches" role="radiogroup" aria-label="Colour">
              {#each variants as v (v.id)}
                {@const out = vStatus(v) === 'out_of_stock'}
                <button
                  type="button"
                  role="radio"
                  aria-checked={variantId === v.id}
                  class="swatch"
                  class:on={variantId === v.id}
                  class:out
                  aria-label={v.name + (out ? ' (out of stock)' : '')}
                  onclick={() => pick(v)}
                >
                  <span class="dot" style:background={hexOk(v.colour_hex) ? v.colour_hex : undefined} class:plain={!hexOk(v.colour_hex)}></span>
                  <span class="sn">{v.name}</span>
                </button>
              {/each}
            </div>
          </div>
        {/if}
        {#if p.sizes?.length}
          <div class="opt">
            <span class="ol">Size <b>{size}</b></span>
            <div class="chips">
              {#each p.sizes as z}
                <button type="button" class:on={size === z} onclick={() => (size = z)}>{z}</button>
              {/each}
            </div>
          </div>
        {/if}

        <!-- Actions -->
        {#if inCart}
          <a class="btn btn--block cartbtn added" href="/cart"><Icon name="check" size={17} /> Added — View Enquiry Cart ({cart.count})</a>
        {:else if outOfStock}
          <button class="btn btn--block cartbtn" type="button" disabled><Icon name="close" size={17} /> This colour is out of stock</button>
        {:else}
          <button class="btn btn--block cartbtn" type="button" onclick={addToCart}><Icon name="bag" size={17} /> Add to Enquiry Cart</button>
        {/if}
        <div class="actions">
          {#if s.video_call_enabled}
            <a class="btn btn--outline btn--block" href={videoLink} target="_blank" rel="noopener noreferrer"><Icon name="video" size={16} /> Video Call</a>
          {/if}
          <a class="btn btn--block" href={chatLink} target="_blank" rel="noopener noreferrer"><Icon name="whatsapp" size={16} /> Chat</a>
        </div>

        <ul class="trust">
          <li><Icon name="gem" size={17} stroke={1.3} /> Direct from manufacturer</li>
          <li><Icon name="boxes" size={17} stroke={1.3} /> Wholesale pricing</li>
          <li><Icon name="plane" size={17} stroke={1.3} /> India &amp; worldwide</li>
        </ul>

        {#if p.description}
          <div class="desc">
            <h2>Description</h2>
            {#each p.description.split(/\n{2,}/) as para}<p>{para}</p>{/each}
          </div>
        {/if}
      </div>
    </div>
  </div>
</section>

{#if data.related.length}
  <section class="related">
    <div class="container">
      <h2>You may also like</h2>
      <div class="grid grid--products">
        {#each data.related as r (r.id)}
          <ProductCard product={r} price={data.relatedPrices[r.id]} {loggedIn} {status} />
        {/each}
      </div>
    </div>
  </section>
{/if}


<style>
  .pdp {
    padding: 22px 0 clamp(48px, 7vw, 88px);
    background: var(--ivory);
  }
  .grid2 {
    display: grid;
    gap: 28px;
  }
  @media (min-width: 1000px) {
    .grid2 {
      grid-template-columns: minmax(0, 1.08fr) minmax(0, 0.92fr);
      gap: 56px;
      align-items: start;
    }
    .gallery {
      position: sticky;
      top: 110px;
    }
  }

  /* gallery */
  .main {
    position: relative;
    aspect-ratio: 4 / 5;
    overflow: hidden;
    background: var(--white);
    outline: 1px solid var(--burgundy-15);
    outline-offset: 6px;
  }
  .main img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    animation: fade 0.35s ease;
  }
  @keyframes fade {
    from {
      opacity: 0.4;
    }
    to {
      opacity: 1;
    }
  }
  .art {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 14px;
    padding: 12%;
    background: var(--burgundy);
    color: var(--ivory-70);
    font-size: 0.7rem;
    letter-spacing: 0.24em;
    text-transform: uppercase;
  }
  .nav {
    position: absolute;
    top: 50%;
    transform: translateY(-50%);
    width: 40px;
    height: 40px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 0;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.88);
    color: var(--burgundy);
    cursor: pointer;
  }
  .nav.prev {
    left: 10px;
  }
  .nav.prev :global(svg) {
    transform: rotate(180deg);
  }
  .nav.next {
    right: 10px;
  }
  .count {
    position: absolute;
    right: 12px;
    bottom: 12px;
    padding: 3px 10px;
    font-size: 0.72rem;
    background: rgba(69, 16, 32, 0.75);
    color: var(--white);
  }
  .thumbs {
    display: flex;
    gap: 10px;
    margin-top: 16px;
    overflow-x: auto;
    padding: 2px;
  }
  .thumbs button {
    flex: 0 0 68px;
    height: 85px;
    padding: 0;
    border: 1px solid var(--burgundy-15);
    background: var(--white);
    cursor: pointer;
    opacity: 0.7;
  }
  .thumbs button.on {
    opacity: 1;
    border: 2px solid var(--burgundy);
  }
  .thumbs img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  /* info */
  .cat {
    font-size: 0.7rem;
    letter-spacing: 0.24em;
    text-transform: uppercase;
    color: var(--burgundy-accent);
  }
  h1 {
    font-size: clamp(1.7rem, 3vw, 2.5rem);
    font-weight: 600;
    color: var(--charcoal);
    margin: 8px 0 8px;
  }
  .eyebrow {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 12px;
  }
  .eyebrow .sku {
    font-size: 0.7rem;
    letter-spacing: 0.08em;
    color: var(--muted);
    white-space: nowrap;
  }
  .facts {
    list-style: none;
    padding: 0;
    margin: 0 0 18px;
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .facts li {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 12px;
    border: 1px solid var(--burgundy-30);
    border-radius: 999px;
    background: var(--white);
    font-size: 0.82rem;
    font-weight: 600;
    color: var(--charcoal);
    white-space: nowrap;
  }
  .facts .fl {
    font-weight: 500;
    color: var(--muted);
    margin-right: -2px;
  }
  .facts li :global(svg) {
    color: var(--burgundy);
  }
  .facts .stock {
    background: #eef6ef;
    border-color: #cfe5d3;
    color: #2f6b3a;
    font-weight: 600;
  }
  .facts .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: currentColor;
  }
  .facts .stock.out {
    background: #F8F1E9;
    border-color: var(--burgundy-30);
    color: var(--burgundy);
  }
  .pricebox {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 16px 18px;
    background: var(--white);
    border: 1px solid var(--burgundy-15);
    border-left: 3px solid var(--burgundy);
    margin-bottom: 22px;
  }
  .pl {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 0.68rem;
    letter-spacing: 0.18em;
    text-transform: uppercase;
    color: var(--muted);
  }
  .amount {
    font-family: var(--font-display);
    font-size: 2rem;
    font-weight: 700;
    color: var(--burgundy);
    line-height: 1.1;
  }
  .pnote,
  .pmsg {
    font-size: 0.9rem;
    color: var(--charcoal);
  }
  .loginbtn {
    align-self: flex-start;
    margin-top: 6px;
  }
  .opt {
    margin-bottom: 18px;
  }
  .ol {
    display: block;
    margin-bottom: 8px;
    font-size: 0.7rem;
    letter-spacing: 0.18em;
    text-transform: uppercase;
    color: var(--muted);
  }
  .ol b {
    color: var(--charcoal);
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: none;
    font-size: 0.85rem;
    margin-left: 6px;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .chips button {
    min-height: 38px;
    padding: 0 16px;
    border: 1px solid var(--burgundy-30);
    background: var(--white);
    color: var(--charcoal);
    font: inherit;
    font-size: 0.85rem;
    cursor: pointer;
    transition: all 0.2s;
  }
  .chips button:hover {
    border-color: var(--burgundy);
  }
  .swatches {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .swatch {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 40px;
    padding: 0 14px 0 8px;
    border: 1px solid var(--burgundy-30);
    border-radius: 999px;
    background: var(--white);
    color: var(--charcoal);
    font: inherit;
    font-size: 0.85rem;
    cursor: pointer;
    transition: border-color 0.2s, box-shadow 0.2s;
  }
  .swatch .dot {
    width: 24px;
    height: 24px;
    border-radius: 50%;
    border: 1px solid rgba(0, 0, 0, 0.18);
  }
  .swatch .dot.plain {
    background: repeating-linear-gradient(45deg, var(--ivory), var(--ivory) 4px, var(--white) 4px, var(--white) 8px);
  }
  .swatch.on {
    border-color: var(--burgundy);
    box-shadow: 0 0 0 2px var(--burgundy);
    font-weight: 600;
  }
  .swatch.out {
    color: var(--muted);
    border-style: dashed;
  }
  .swatch.out .sn {
    text-decoration: line-through;
  }
  .cartbtn:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
  .chips button.on {
    background: var(--burgundy);
    border-color: var(--burgundy);
    color: var(--white);
  }
  .actions {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 10px;
    margin-top: 6px;
  }
  .actions .btn {
    min-height: 46px;
    letter-spacing: 0.12em;
  }
  .actions .btn:only-child {
    grid-column: 1 / -1;
  }
  .cartbtn {
    min-height: 50px;
    margin-top: 6px;
    margin-bottom: 10px;
    letter-spacing: 0.12em;
    background: var(--burgundy-deep);
    border-color: var(--burgundy-deep);
  }
  .cartbtn.added {
    background: var(--white);
    color: var(--burgundy);
    border: 1px solid var(--burgundy);
  }
  .trust {
    list-style: none;
    padding: 14px 0;
    margin: 22px 0;
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    border-top: 1px solid var(--burgundy-15);
    border-bottom: 1px solid var(--burgundy-15);
  }
  .trust li {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    text-align: center;
    font-size: 0.68rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--charcoal);
  }
  .trust li :global(svg) {
    color: var(--burgundy);
  }
  .desc h2 {
    font-size: 1.4rem;
    margin: 0 0 10px;
  }
  .video {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin: -8px 0 14px;
    font-size: 0.85rem;
    font-weight: 500;
  }
  .desc {
    margin-top: 26px;
  }
  .desc p {
    color: var(--muted);
    white-space: pre-line;
  }

  .related {
    padding: clamp(44px, 6vw, 80px) 0;
    background: var(--white);
  }
  .related h2 {
    text-align: center;
    margin-bottom: 28px;
  }

  /* phones: compact layout, small Video Call / Chat buttons under the quantity */
  @media (max-width: 759px) {
    .pdp { padding-top: 12px; }
    .breadcrumbs { margin-bottom: 10px; }
    .grid2 { gap: 18px; }
    .main { aspect-ratio: 1 / 1; outline-offset: 4px; }
    .thumbs { margin-top: 10px; gap: 8px; }
    .thumbs button { flex-basis: 52px; height: 52px; }
    h1 { font-size: 1.45rem; margin: 4px 0 6px; }
    /* one line on phones; scrolls sideways only if a material name is very long */
    .facts { flex-wrap: nowrap; gap: 5px; margin-bottom: 14px; overflow-x: auto; scrollbar-width: none; }
    .facts::-webkit-scrollbar { display: none; }
    .facts li { flex: none; gap: 4px; padding: 4px 8px; font-size: 0.68rem; }
    .facts li :global(svg) { width: 12px; height: 12px; }
    .facts .dot { width: 6px; height: 6px; }
    .pricebox { padding: 10px 12px; margin-bottom: 14px; flex-direction: row; flex-wrap: wrap; align-items: center; gap: 4px 10px; }
    .pricebox .pl { flex-basis: 100%; font-size: 0.62rem; }
    .pmsg { font-size: 0.82rem; flex: 1 1 auto; }
    .amount { font-size: 1.6rem; }
    .loginbtn { min-height: 34px; padding: 0 14px; font-size: 0.64rem; margin-top: 2px; }
    .opt { margin-bottom: 12px; display: flex; align-items: center; flex-wrap: wrap; gap: 6px 12px; }
    .ol { margin-bottom: 0; font-size: 0.62rem; min-width: 74px; }
    .ol b { display: none; }
      .chips { gap: 6px; }
    .chips button { min-height: 32px; padding: 0 12px; font-size: 0.78rem; }
    .cartbtn { min-height: 44px; font-size: 0.7rem; margin-bottom: 8px; }
    .actions { gap: 8px; margin-top: 2px; }
    .actions .btn { min-height: 38px; padding: 0 10px; font-size: 0.66rem; letter-spacing: 0.1em; }
      .trust { margin: 14px 0; padding: 10px 0; }
    .trust li { font-size: 0.58rem; gap: 4px; }
    .desc h2 { font-size: 1.15rem; margin-bottom: 4px; }
    .desc { margin-top: 16px; }
    .desc p { font-size: 0.88rem; }
  }
</style>
