<script lang="ts">
  import { page } from '$app/state';
  import Seo from '$lib/components/Seo.svelte';
  import { formatDate } from '$lib/format';
  import { inr } from '$lib/gst';
  let { data } = $props();
  function pageHref(n: number) {
    const u = new URL(page.url);
    u.searchParams.set('page', String(n));
    return u.pathname + u.search;
  }
</script>

<Seo title="Invoices — Admin" noindex />

<div class="head">
  <h1>GST invoices</h1>
  <div class="hbtns"><a class="btn btn--outline" href="/admin/invoices/settings">Bill details</a><a class="btn" href="/admin/invoices/new">+ New invoice</a></div>
</div>

<section class="month" aria-label="This month">
  <div><span>{data.month.label}</span><strong>{data.month.count} invoice{data.month.count === 1 ? '' : 's'}</strong></div>
  <div><span>Taxable value</span><strong>₹{inr(data.month.taxable)}</strong></div>
  <div><span>GST collected</span><strong>₹{inr(data.month.gst)}</strong></div>
  <div><span>Total billed</span><strong>₹{inr(data.month.total)}</strong></div>
</section>

<form class="filters" method="GET">
  <input type="search" name="q" value={data.q} placeholder="Customer, invoice number or GST number" aria-label="Search invoices" />
  <button class="btn btn--sm" type="submit">Search</button>
</form>
<p class="muted">{data.total} invoice{data.total === 1 ? '' : 's'}</p>

<div class="table-wrap">
  <table class="rt">
    <thead><tr><th>Invoice</th><th>Date</th><th>Customer</th><th>GST</th><th>Total</th><th>Status</th></tr></thead>
    <tbody>
      {#each data.invoices as i (i.id)}
        <tr class:cancelled={i.status === 'cancelled'}>
          <td data-label="Invoice"><a href={`/admin/invoices/${i.id}`}><strong>{i.invoice_no}</strong></a></td>
          <td data-label="Date">{formatDate(i.invoice_date)}</td>
          <td data-label="Customer">{i.buyer_name}<br /><span class="muted">{i.buyer_state}</span></td>
          <td data-label="GST">₹{inr(Number(i.cgst) + Number(i.sgst) + Number(i.igst))}<br /><span class="muted">{i.supply_type === 'intra' ? 'CGST + SGST' : 'IGST'}</span></td>
          <td data-label="Total"><strong>₹{inr(Number(i.total))}</strong></td>
          <td data-label="Status"><span class="badge" class:badge--solid={i.status === 'issued'}>{i.status}</span></td>
        </tr>
      {:else}
        <tr><td colspan="6" class="muted">No invoices yet. Tap “New invoice” to make your first bill.</td></tr>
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
  .head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  .hbtns { display: flex; gap: 8px; flex-wrap: wrap; }
  .month { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin: 14px 0 18px; }
  @media (min-width: 760px) { .month { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
  .month div { background: var(--white); border: 1px solid var(--line, #e8dccf); border-radius: 12px; padding: 12px 14px; display: grid; gap: 2px; }
  .month span { font-size: 0.78rem; color: var(--text-muted, #756666); }
  .month strong { font-size: 1.05rem; color: var(--burgundy-deep, #650d26); }
  .cancelled td { opacity: 0.55; }
  .pager { display: flex; gap: 16px; justify-content: center; margin-top: 18px; }
</style>
