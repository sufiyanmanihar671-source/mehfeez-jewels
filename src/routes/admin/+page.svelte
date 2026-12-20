<script lang="ts">
  import Seo from '$lib/components/Seo.svelte';
  import { formatDate, formatPrice } from '$lib/format';
  import Icon from '$lib/components/Icon.svelte';
  let { data } = $props();
  const s = $derived(data.stats);
  const groups = $derived([
    {
      title: 'Customers',
      items: [
        { label: 'Total', value: s.customers_total, href: '/admin/customers' },
        { label: 'Approved', value: s.customers_approved, href: '/admin/customers?status=approved' },
        { label: 'Pending', value: s.customers_pending, href: '/admin/customers?status=pending', hot: true },
        { label: 'Rejected', value: s.customers_rejected, href: '/admin/customers?status=rejected' }
      ]
    },
    {
      title: 'Catalogue & enquiries',
      items: [
        { label: 'Live designs', value: `${s.products_published ?? 0}/${s.products_total ?? 0}`, href: '/admin/products' },
        { label: 'Categories', value: s.categories_total, href: '/admin/categories' },
        { label: 'New enquiries', value: s.enquiries_new, href: '/admin/enquiries?status=new', hot: true },
        { label: 'All enquiries', value: s.enquiries_total, href: '/admin/enquiries' }
      ]
    }
  ]);
  const actions = $derived([
    { href: '/admin/products/new', label: 'Add product', icon: 'designs' as const, primary: true },
    { href: '/admin/invoices/new', label: 'New GST bill', icon: 'tag' as const },
    { href: '/admin/khata', label: 'Udhaar khata', icon: 'handshake' as const, sub: data.khataDue > 0 ? `${formatPrice(data.khataDue)} baaki` : '' },
    { href: '/admin/khata/bill/new', label: 'New credit bill', icon: 'box' as const },
    { href: '/admin/khata/report', label: 'Sales report', icon: 'handshake' as const, sub: '' },
    { href: '/admin/customers?status=pending', label: 'Approve customers', icon: 'user' as const, count: s.customers_pending },
    { href: '/admin/enquiries?status=new', label: 'New enquiries', icon: 'mail' as const, count: s.enquiries_new }
  ]);
  const today = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
</script>

<Seo title="Admin dashboard" noindex />

<div class="hello">
  <h1>Dashboard</h1>
  <p class="muted">{today}</p>
</div>

{#if data.lowStock.length}
  <section class="alert-box" aria-label="Low stock alert">
    <div class="toolbar">
      <h2>⚠ Low stock ({data.lowStock.length})</h2>
      <a href="/admin/products">All products</a>
    </div>
    <p class="muted small">Out of stock, “Limited stock”, or {data.lowStockQty} or fewer pieces left.</p>
    <ul class="list">
      {#each data.lowStock.slice(0, 8) as p (p.id)}
        <li>
          <a href={`/admin/products/${p.id}`}><strong>{p.name}</strong> <span class="muted">{p.sku}</span></a>
          <span class="issues" class:out={p.out}>{p.issues.join(' · ')}</span>
        </li>
      {/each}
    </ul>
    {#if data.lowStock.length > 8}<p class="muted small">+ {data.lowStock.length - 8} more. Open Products to see all.</p>{/if}
  </section>
{/if}

<nav class="quick" aria-label="Quick actions">
  {#each actions as a (a.href)}
    <a class:primary={a.primary} href={a.href}>
      <span class="qi"><Icon name={a.icon} size={20} stroke={1.5} /></span>
      <span class="ql">{a.label}{#if 'sub' in a && a.sub}<small>{a.sub}</small>{/if}</span>
      {#if a.count}<span class="qc">{a.count}</span>{/if}
    </a>
  {/each}
</nav>

{#each groups as g (g.title)}
  <section class="stats" aria-label={g.title}>
    <h2 class="sh">{g.title}</h2>
    <div class="row">
      {#each g.items as t (t.label)}
        <a class="stat" class:hot={t.hot && Number(t.value) > 0} href={t.href}>
          <span class="v">{t.value ?? 0}</span>
          <span class="l">{t.label}</span>
        </a>
      {/each}
    </div>
  </section>
{/each}

<div class="two">
  <section class="card">
    <div class="toolbar"><h2>Awaiting approval</h2><a href="/admin/customers?status=pending">View all</a></div>
    {#if data.pending.length}
      <ul class="list">
        {#each data.pending as c (c.id)}
          <li><a href={`/admin/customers/${c.id}`}><strong>{c.company_name || c.full_name}</strong></a><span class="muted">{c.country} · {formatDate(c.created_at)}</span></li>
        {/each}
      </ul>
    {:else}<p class="muted">No customers are waiting for approval.</p>{/if}
  </section>
  <section class="card">
    <div class="toolbar"><h2>Latest enquiries</h2><a href="/admin/enquiries">View all</a></div>
    {#if data.enquiries.length}
      <ul class="list">
        {#each data.enquiries as e (e.id)}
          <li>
            <a href={`/admin/enquiries/${e.id}`}><strong>{e.business_name}</strong> — {e.full_name}</a>
            <span class="muted">{e.country} · {formatDate(e.created_at)} · <span class="badge">{e.status.replace('_', ' ')}</span></span>
          </li>
        {/each}
      </ul>
    {:else}<p class="muted">No enquiries yet.</p>{/if}
  </section>
</div>

<style>
  .alert-box {
    margin-bottom: 20px;
    padding: 14px 16px;
    background: #fff7ee;
    border: 1px solid #ecc9a0;
    border-left: 4px solid #c26a14;
  }
  .alert-box h2 {
    margin: 0;
    font-size: 1.25rem;
    color: #8a4a0c;
  }
  .alert-box .toolbar {
    margin-bottom: 4px;
  }
  .small {
    font-size: 0.82rem;
    margin: 0 0 6px;
  }
  .issues {
    font-size: 0.85rem;
    font-weight: 600;
    color: #8a4a0c;
  }
  .issues.out {
    color: var(--burgundy);
  }
  .hello {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    margin-bottom: 16px;
  }
  .hello h1 {
    margin: 0;
  }
  .hello p {
    margin: 0;
    font-size: 0.85rem;
  }
  .quick {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
    margin-bottom: 22px;
  }
  @media (min-width: 900px) {
    .quick {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }
  .quick a {
    position: relative;
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 60px;
    padding: 10px 12px;
    background: var(--white);
    border: 1px solid var(--charcoal-08);
    border-radius: 14px;
    box-shadow: 0 1px 4px rgba(48, 35, 35, 0.06);
    color: var(--charcoal);
    font-weight: 600;
    font-size: 0.9rem;
    line-height: 1.2;
    text-decoration: none !important;
  }
  .quick a.primary {
    background: var(--burgundy);
    border-color: var(--burgundy);
    color: var(--white);
  }
  .qi {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    border-radius: 999px;
    background: var(--cream, #f8f1e9);
    color: var(--burgundy);
  }
  .primary .qi {
    background: rgba(255, 249, 243, 0.16);
    color: var(--white);
  }
  .ql {
    display: grid;
  }
  .ql small {
    font-weight: 600;
    font-size: 0.74rem;
    color: var(--burgundy);
  }
  .qc {
    position: absolute;
    top: 8px;
    right: 10px;
    min-width: 22px;
    padding: 1px 7px;
    border-radius: 999px;
    background: var(--burgundy);
    color: var(--white);
    font-size: 0.72rem;
    text-align: center;
  }
  .stats {
    margin-bottom: 18px;
    padding: 14px;
    background: var(--white);
    border: 1px solid var(--charcoal-08);
    border-radius: 14px;
    box-shadow: 0 1px 4px rgba(48, 35, 35, 0.06);
  }
  .sh {
    font-family: var(--font-body);
    font-size: 0.72rem !important;
    font-weight: 600;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--muted, #756666);
    margin: 0 0 10px !important;
  }
  .row {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 6px;
  }
  .stat {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 8px 6px;
    border-radius: 10px;
    text-align: center;
    color: var(--charcoal);
    text-decoration: none !important;
  }
  .stat:hover {
    background: var(--cream, #f8f1e9);
  }
  .stat.hot {
    background: var(--burgundy-08, #f3e6ea);
  }
  .v {
    font-family: var(--font-body);
    font-size: 1.45rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums lining-nums;
    color: var(--burgundy);
    line-height: 1.1;
  }
  .l {
    font-size: 0.74rem;
    line-height: 1.2;
    color: var(--charcoal-70);
  }
  .two {
    display: grid;
    gap: 20px;
  }
  @media (min-width: 1100px) {
    .two {
      grid-template-columns: 1fr 1fr;
    }
  }
  h2 {
    font-size: 1.4rem;
    margin: 0;
  }
  .list {
    list-style: none;
    padding: 0;
    margin: 0;
  }
  .list li {
    display: flex;
    flex-direction: column;
    padding: 10px 0;
    border-bottom: 1px solid var(--charcoal-08);
    font-size: 0.93rem;
  }
</style>
