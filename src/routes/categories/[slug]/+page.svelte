<script lang="ts">
  import Seo from '$lib/components/Seo.svelte';
  import ProductListing from '$lib/components/ProductListing.svelte';
  import { imageUrl } from '$lib/image';
  let { data } = $props();
</script>

<Seo
  title={`${data.category.name} — Wholesale`}
  description={data.category.description ?? `Wholesale ${data.category.name} from Mehfeez Jewels, artificial jewellery manufacturer in Mumbai.`}
  noindex={!!data.q || data.page > 1}
/>

<section class="page-hero page-hero--compact">
  <div class="container">
    {#if data.main}<span class="eyebrow">{data.main.name}</span>{/if}
    <h1>{data.category.name}</h1>
  </div>
</section>

<section class="section">
  <div class="container">
    <nav class="breadcrumbs" aria-label="Breadcrumb">
      <a href="/">Home</a><span>/</span><a href="/categories">Categories</a><span>/</span>
      {#if data.main}<a href={`/categories/${data.main.slug}`}>{data.main.name}</a><span>/</span>{/if}
      <span>{data.category.name}</span>
    </nav>
    {#if data.subs.length}
      {@const top = data.main ?? data.category}
      <nav class="subs" aria-label={`${top.name} subcategories`}>
        {#each [{ ...top, name: `All ${top.name}`, all: true }, ...data.subs.map((x) => ({ ...x, all: false }))] as s (s.id)}
          <a href={`/categories/${s.slug}`} class:on={s.all ? !data.main : s.id === data.category.id}>
            <span class="frame" class:noimg={!s.photo}>
              {#if s.photo}
                <img src={imageUrl(s.photo, 360)} alt="" loading="lazy" decoding="async" width="180" height="225" />
              {:else}
                <span class="fname">{s.all ? 'All' : s.name}</span>
              {/if}
            </span>
            <strong>{s.name}</strong>
          </a>
        {/each}
      </nav>
    {/if}
    <ProductListing
      products={data.products}
      prices={data.prices}
      total={data.total}
      pageNo={data.page}
      pages={data.pages}
      q={data.q}
      show={data.show}
      sort={data.sort}
      categories={data.categories}
      minimal
      activeCategory={data.category.slug}
      loggedIn={!!data.user}
      status={data.profile?.status}
    />
  </div>
</section>

<style>
  .subs {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: 132px;
    gap: 14px;
    overflow-x: auto;
    padding: 4px 2px 22px;
    scrollbar-width: thin;
  }
  .subs a {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    text-align: center;
    text-decoration: none !important;
  }
  .frame {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    aspect-ratio: 4 / 5;
    overflow: hidden;
    border-radius: 10px;
    background: var(--white);
    border: 2px solid transparent;
    box-shadow: 0 2px 10px rgba(48, 35, 35, 0.08);
    transition: border-color 0.2s;
  }
  .frame img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .frame.noimg {
    background: var(--burgundy-deep, #480819);
  }
  .fname {
    font-family: var(--font-display);
    font-size: 1rem;
    line-height: 1.15;
    color: var(--ivory);
    padding: 0 8px;
  }
  .subs strong {
    font-family: var(--font-display);
    font-size: 0.95rem;
    font-weight: 600;
    line-height: 1.2;
    color: var(--charcoal);
  }
  .subs a:hover .frame,
  .subs a.on .frame {
    border-color: var(--burgundy);
  }
  .subs a.on strong {
    color: var(--burgundy);
  }
  @media (max-width: 600px) {
    .subs {
      grid-auto-columns: 104px;
      gap: 10px;
    }
    .subs strong {
      font-size: 0.85rem;
    }
  }
</style>
