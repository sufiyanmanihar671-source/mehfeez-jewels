<script lang="ts">
  import { page } from '$app/state';
  import Seo from '$lib/components/Seo.svelte';

  // Which admin section the missing page belongs to, so the button goes back to the right list.
  const SECTIONS: [RegExp, string, string, string][] = [
    [/^\/admin\/khata/, '/admin/khata', 'Credit billing', 'This customer, bill or return was not found. It may have been deleted, or the link is old.'],
    [/^\/admin\/products/, '/admin/products', 'Products', 'This design was not found. It may have been deleted, or the link is old.'],
    [/^\/admin\/invoices/, '/admin/invoices', 'Invoices', 'This invoice was not found. The link may be old.'],
    [/^\/admin\/customers/, '/admin/customers', 'Customers', 'This customer account was not found. It may have been deleted.'],
    [/^\/admin\/enquiries/, '/admin/enquiries', 'Enquiries', 'This enquiry was not found. It may have been deleted.']
  ];
  const sec = $derived(SECTIONS.find(([re]) => re.test(page.url.pathname)));
  const notFound = $derived(page.status === 404);
</script>

<Seo title={notFound ? 'Not found — Admin' : 'Something went wrong — Admin'} noindex />

<section class="card err">
  <p class="code">{notFound ? 'Not found' : `Error ${page.status}`}</p>
  <h1>{notFound ? 'This page is not there any more' : 'Something went wrong'}</h1>
  <p class="muted">
    {#if notFound}{sec ? sec[3] : 'The link may be old or the item was deleted.'}{:else}Please try again. If it keeps happening, reload the page.{/if}
  </p>
  <div class="row">
    {#if sec}<a class="btn" href={sec[1]}>← Back to {sec[2]}</a>{/if}
    <a class="btn {sec ? 'btn--outline' : ''}" href="/admin">Admin home</a>
    {#if !notFound}<button class="btn btn--outline" type="button" onclick={() => location.reload()}>Reload</button>{/if}
  </div>
</section>

<style>
  .err {
    max-width: 560px;
    margin: 24px auto;
    text-align: center;
    padding: 28px 20px;
  }
  .code {
    margin: 0;
    font-size: 0.78rem;
    font-weight: 700;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--burgundy);
  }
  h1 {
    margin: 8px 0;
    font-size: clamp(1.5rem, 5vw, 2rem);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    justify-content: center;
    margin-top: 18px;
  }
</style>
