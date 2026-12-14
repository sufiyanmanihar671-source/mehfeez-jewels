<script lang="ts">
  import Seo from '$lib/components/Seo.svelte';
  import ProductListing from '$lib/components/ProductListing.svelte';
  import { imageUrl } from '$lib/image';
  import type { Category } from '$lib/types';
  let { data } = $props();
</script>

<Seo
  title={`${data.category.name} — Wholesale`}
  description={data.category.description ?? `Wholesale ${data.category.name} from Mehfeez Jewels, artificial jewellery manufacturer in Mumbai.`}
  noindex={!data.picker && (data.all || !!data.q || data.page > 1)}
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
    {#snippet box(s: Category, href: string, label: string, on: boolean)}
      <a {href} class:on>
        <span class="frame" class:noimg={!s.photo}>
          {#if s.photo}
            <img src={imageUrl(s.photo, 480)} alt="" loading="lazy" decoding="async" width="240" height="300" />
          {:else}
            <span class="fname">{label}</span>
          {/if}
        </span>
        <strong>{label}</strong>
      </a>
    {/snippet}
    {#snippet boxes(cls: string)}
      {@const top = data.main ?? data.category}
      <nav class={cls} aria-label={`${top.name} subcategories`}>
        {@render box(top, `/categories/${top.slug}?all=1`, `All ${top.name}`, data.all)}
        {#each data.subs as s (s.id)}{@render box(s, `/categories/${s.slug}`, s.name, s.id === data.category.id)}{/each}
      </nav>
    {/snippet}
    {#if data.picker}
      <!-- Main category with subcategories: just the photo boxes -->
      {@render boxes('pick')}
    {:else}
      {#if data.subs.length}{@render boxes('subs')}{/if}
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
    {/if}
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
  .pick {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
    gap: 22px 18px;
    padding-bottom: 20px;
  }
  .pick strong {
    font-size: 1.1rem !important;
  }
  .subs a,
  .pick a {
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
  .subs strong,
  .pick strong {
    font-family: var(--font-display);
    font-size: 0.95rem;
    font-weight: 600;
    line-height: 1.2;
    color: var(--charcoal);
  }
  .subs a:hover .frame,
  .pick a:hover .frame,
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
    .pick {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 16px 12px;
    }
    .pick strong {
      font-size: 0.98rem !important;
    }
  }
</style>
