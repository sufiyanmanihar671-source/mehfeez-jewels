<script lang="ts">
  import { enhance } from '$app/forms';
  import Seo from '$lib/components/Seo.svelte';
  import { formatDate, formatPrice } from '$lib/format';
  let { data, form } = $props();
  let adding = $state(false);
  const v = $derived((form?.values ?? {}) as Record<string, string>);
  const e = $derived((form && 'errors' in form ? form.errors : {}) as Record<string, string>);
  $effect(() => {
    if (form && 'errors' in form) adding = true;
  });
</script>

<Seo title="Udhaar khata — Admin" noindex />

<div class="toolbar">
  <div>
    <h1>Udhaar khata</h1>
    <p class="muted sub">Shop bills on credit and payments — every customer’s bills are numbered 1, 2, 3 … Separate from GST invoices.</p>
  </div>
  <div class="acts">
    <button class="btn btn--sm btn--outline" type="button" onclick={() => (adding = !adding)}>+ Customer</button>
    <a class="btn btn--sm" href="/admin/khata/bill/new">+ New bill</a>
  </div>
</div>

<div class="sum">
  <div class="due">
    <span class="l">Total baaki (to receive)</span>
    <span class="v">{formatPrice(data.totalDue)}</span>
  </div>
  <div>
    <span class="l">Customers with baaki</span>
    <span class="v small">{data.dueCount}</span>
  </div>
</div>

{#if form?.message}<div class="alert alert--error">{form.message}</div>{/if}

{#if adding}
  <form class="card add" method="POST" action="?/addParty" use:enhance>
    <h2>New customer</h2>
    <div class="form-grid form-grid--2">
      <div class="field">
        <label for="p-name">Name / shop *</label>
        <input id="p-name" name="name" required value={v.name ?? ''} placeholder="e.g. Raju Jewellers" />
        {#if e.name}<span class="field-error">{e.name}</span>{/if}
      </div>
      <div class="field">
        <label for="p-phone">Mobile (WhatsApp)</label>
        <input id="p-phone" name="phone" type="tel" value={v.phone ?? ''} placeholder="98200 00000" />
        {#if e.phone}<span class="field-error">{e.phone}</span>{/if}
      </div>
      <div class="field">
        <label for="p-city">City</label>
        <input id="p-city" name="city" value={v.city ?? ''} />
      </div>
      <div class="field">
        <label for="p-gst">GSTIN (optional)</label>
        <input id="p-gst" name="gstin" value={v.gstin ?? ''} />
        {#if e.gstin}<span class="field-error">{e.gstin}</span>{/if}
      </div>
    </div>
    <div class="field">
      <label for="p-addr">Address (optional)</label>
      <input id="p-addr" name="address" value={v.address ?? ''} />
    </div>
    <div class="old">
      <p class="old-h">Old balance <span class="muted">(purana baaki, from before the khata — leave empty if none)</span></p>
      <div class="form-grid form-grid--2">
        <div class="field">
          <label for="p-open">Amount due ₹</label>
          <input id="p-open" name="opening_balance" type="number" inputmode="decimal" step="0.01" value={v.opening_balance ?? ''} placeholder="0" />
          <span class="hint">Use a minus sign if the customer has paid you in advance.</span>
          {#if e.opening_balance}<span class="field-error">{e.opening_balance}</span>{/if}
        </div>
        <div class="field">
          <label for="p-odate">As on date</label>
          <input id="p-odate" name="opening_date" type="date" value={v.opening_date ?? ''} />
        </div>
      </div>
    </div>
    <div class="row">
      <button class="btn" type="submit">Save customer</button>
      <button class="btn btn--outline" type="button" onclick={() => (adding = false)}>Cancel</button>
    </div>
  </form>
{/if}

<form class="find" method="GET">
  <input type="search" name="q" value={data.q} placeholder="Search name, phone or city" aria-label="Search customers" />
  <button class="btn btn--sm" type="submit">Search</button>
</form>
<nav class="chips" aria-label="Show">
  <a class="btn btn--sm" class:btn--outline={data.show !== 'due' || data.q} href="/admin/khata">With baaki</a>
  <a class="btn btn--sm" class:btn--outline={data.show !== 'all' || data.q} href="/admin/khata?show=all">All customers ({data.allCount})</a>
</nav>

<div class="list">
  {#each data.parties as p (p.id)}
    <a class="party" href={`/admin/khata/${p.id}`}>
      <span class="who">
        <strong>{p.name}</strong>
        <span class="muted">{[p.city, p.phone].filter(Boolean).join(' · ') || '—'}</span>
        {#if p.bal.last_activity}<span class="muted tiny">Last: {formatDate(p.bal.last_activity)}</span>{/if}
      </span>
      <span class="amt" class:zero={p.bal.balance === 0} class:adv={p.bal.balance < 0}>
        {#if p.bal.balance < 0}
          <small>Advance</small>{formatPrice(-p.bal.balance)}
        {:else}
          <small>{p.bal.balance === 0 ? 'Clear' : 'Baaki'}</small>{formatPrice(p.bal.balance)}
        {/if}
      </span>
    </a>
  {:else}
    <p class="muted empty">
      {#if data.q}No customer matches “{data.q}”.{:else if data.show === 'due'}No baaki — everyone has paid. <a href="/admin/khata?show=all">See all customers</a>{:else}No customers yet — tap “+ Customer”.{/if}
    </p>
  {/each}
</div>

<style>
  .sub { margin-top: 2px; }
  .acts { display: flex; gap: 8px; flex-wrap: wrap; }
  .sum { display: grid; grid-template-columns: 2fr 1fr; gap: 10px; margin: 6px 0 16px; }
  .sum > div { background: var(--white); border: 1px solid var(--charcoal-08); border-radius: 14px; padding: 14px 16px; display: grid; gap: 2px; }
  .sum .due { background: var(--burgundy); border-color: var(--burgundy); color: var(--white); }
  .l { font-size: 0.78rem; opacity: 0.85; }
  .v { font-size: 1.6rem; font-weight: 600; font-variant-numeric: tabular-nums lining-nums; }
  .v.small { color: var(--burgundy); }
  .add { display: grid; gap: 12px; margin-bottom: 16px; }
  .add h2 { font-size: 1.3rem; margin: 0; }
  .row { display: flex; gap: 8px; flex-wrap: wrap; }
  .old { padding: 12px 14px; border-radius: 12px; background: var(--cream, #f8f1e9); }
  .old-h { margin: 0 0 8px; font-weight: 600; font-size: 0.92rem; }
  .old-h .muted { font-weight: 400; font-size: 0.82rem; }
  .find { display: flex; gap: 8px; margin-bottom: 8px; }
  .find input { flex: 1; min-height: 44px; }
  .chips { margin-bottom: 12px; }
  .list { display: grid; gap: 8px; }
  .party { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 14px; background: var(--white); border: 1px solid var(--charcoal-08); border-radius: 12px; color: var(--charcoal); text-decoration: none !important; }
  .party:hover { border-color: var(--burgundy); }
  .who { display: grid; gap: 2px; min-width: 0; }
  .who strong { font-size: 1rem; }
  .who .muted { font-size: 0.84rem; }
  .tiny { font-size: 0.74rem !important; }
  .amt { text-align: right; font-weight: 700; font-size: 1.05rem; color: var(--burgundy); white-space: nowrap; font-variant-numeric: tabular-nums lining-nums; display: grid; }
  .amt small { font-size: 0.68rem; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; opacity: 0.75; }
  .amt.zero { color: #1d7a3e; }
  .amt.adv { color: #1d7a3e; }
  .empty { padding: 10px 0; }
  @media (max-width: 600px) {
    .sum { grid-template-columns: 1fr 1fr; }
    .v { font-size: 1.3rem; }
  }
</style>
