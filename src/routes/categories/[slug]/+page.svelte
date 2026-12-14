<script lang="ts">
  import Seo from '$lib/components/Seo.svelte';
  import ProductListing from '$lib/components/ProductListing.svelte';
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
      <nav class="chips" aria-label="Subcategories">
        <a href={`/categories/${top.slug}`} class:on={!data.main}>All {top.name}</a>
        {#each data.subs as s (s.id)}<a href={`/categories/${s.slug}`} class:on={s.id === data.category.id}>{s.name}</a>{/each}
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
  .chips {
    display: flex;
    gap: 8px;
    overflow-x: auto;
    padding: 4px 0 18px;
    scrollbar-width: none;
  }
  .chips a {
    flex: none;
    border: 1px solid var(--burgundy);
    color: var(--burgundy);
    border-radius: 999px;
    padding: 7px 16px;
    font-size: 0.88rem;
    text-decoration: none;
    white-space: nowrap;
  }
  .chips a.on,
  .chips a:hover {
    background: var(--burgundy);
    color: var(--white);
  }
</style>
