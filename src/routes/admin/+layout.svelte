<script lang="ts">
  import { page } from '$app/state';
  import Icon from '$lib/components/Icon.svelte';
  import { onMount } from 'svelte';
  import { backup } from '$lib/backup.svelte';
  import SaveToast from '$lib/components/admin/SaveToast.svelte';

  // Weekly backup into the chosen folder when the admin panel is opened on a computer.
  onMount(() => {
    backup.auto();
  });

  let { data, children } = $props();

  type Item = { href: string; label: string; short: string; icon: 'home' | 'user' | 'designs' | 'mail' | 'grid' | 'image' | 'settings' | 'tag' | 'handshake'; exact?: boolean; count?: number };
  const nav = $derived<Item[]>([
    { href: '/admin', label: 'Dashboard', short: 'Home', icon: 'home', exact: true },
    { href: '/admin/customers', label: 'Customers', short: 'Customers', icon: 'user', count: data.pendingCount },
    { href: '/admin/products', label: 'Products & Prices', short: 'Products', icon: 'designs' },
    { href: '/admin/khata', label: 'Credit Billing', short: 'Billing', icon: 'handshake' },
    { href: '/admin/enquiries', label: 'Enquiries', short: 'Enquiries', icon: 'mail', count: data.newEnquiries },
    { href: '/admin/invoices', label: 'GST Invoices', short: 'Invoices', icon: 'tag' },
    { href: '/admin/categories', label: 'Categories', short: 'Categories', icon: 'grid' },
    { href: '/admin/hero', label: 'Homepage Slides', short: 'Slides', icon: 'image' },
    { href: '/admin/settings', label: 'Settings', short: 'Settings', icon: 'settings' }
  ]);
  // Phone bottom bar: the five most used sections + "More" for the rest.
  const main = $derived(nav.slice(0, 5));
  const more = $derived(nav.slice(5));

  const isActive = (href: string, exact?: boolean) => (exact ? page.url.pathname === href : page.url.pathname.startsWith(href));
  const moreActive = $derived(more.some((n) => isActive(n.href)));
  const current = $derived([...nav].reverse().find((n) => isActive(n.href, n.exact))?.short ?? '');

  let sheet = $state(false);
  $effect(() => {
    page.url.pathname;
    sheet = false;
  });
</script>

<svelte:head><meta name="robots" content="noindex, nofollow" /></svelte:head>
<svelte:window onkeydown={(e) => e.key === 'Escape' && (sheet = false)} />

<SaveToast />

<!-- Phone: compact app bar (the website header is hidden in the admin on phones) -->
<header class="appbar">
  <a class="brand" href="/admin" aria-label="Admin dashboard">
    <img src="/brand/mehfeez-jewels-white.png" alt="Mehfeez Jewels" height="34" />
    <span class="tag">Admin</span>
  </a>
  <span class="here">{current}</span>
  <a class="site" href="/" target="_blank" aria-label="View website"><Icon name="globe" size={20} stroke={1.5} /></a>
</header>

<!-- Weekly backup status (computer only; see Settings > Backup) -->
{#if backup.busy || backup.needsAllow || (backup.result && !page.url.pathname.startsWith('/admin/settings')) || (backup.error && !page.url.pathname.startsWith('/admin/settings'))}
  <div class="bk" role="status">
    {#if backup.busy}
      <span>💾 Backing up… {backup.progress}</span>
    {:else if backup.needsAllow}
      <span>💾 Weekly backup is due.</span>
      <button type="button" onclick={() => backup.now()}>Allow & back up</button>
      <button type="button" class="x" aria-label="Later" onclick={() => (backup.needsAllow = false)}>✕</button>
    {:else if backup.error}
      <span>⚠ Backup failed: {backup.error}</span>
      <button type="button" class="x" aria-label="Close" onclick={() => (backup.error = '')}>✕</button>
    {:else if backup.result}
      <span>✓ Backup saved in {backup.result.folder}</span>
      <button type="button" class="x" aria-label="Close" onclick={() => (backup.result = null)}>✕</button>
    {/if}
  </div>
{/if}

<div class="admin">
  <!-- Desktop sidebar -->
  <aside class="side">
    <div class="title">Admin panel</div>
    <nav aria-label="Admin">
      {#each nav as n}
        <a href={n.href} class:active={isActive(n.href, n.exact)}>
          <Icon name={n.icon} size={18} stroke={1.5} />
          <span class="lbl">{n.label}</span>
          {#if n.count}<span class="count">{n.count}</span>{/if}
        </a>
      {/each}
    </nav>
    <div class="foot">
      <a href="/" target="_blank">View website ↗</a>
      <form method="POST" action="/logout"><button type="submit">Logout</button></form>
    </div>
  </aside>

  <div class="content">
    {@render children()}
  </div>
</div>

<!-- Phone: bottom tab bar -->
{#if sheet}
  <button class="backdrop" type="button" aria-label="Close menu" onclick={() => (sheet = false)}></button>
  <div class="sheet" role="dialog" aria-modal="true" aria-label="More admin sections">
    <div class="sheet-grid">
      {#each more as n}
        <a href={n.href} class:active={isActive(n.href)}><Icon name={n.icon} size={22} stroke={1.4} /><span>{n.label}</span></a>
      {/each}
      <a href="/" target="_blank"><Icon name="globe" size={22} stroke={1.4} /><span>View website</span></a>
    </div>
    <form method="POST" action="/logout"><button class="btn btn--outline btn--block" type="submit">Logout</button></form>
  </div>
{/if}
<nav class="tabs" aria-label="Admin sections">
  {#each main as n}
    <a href={n.href} class:on={isActive(n.href, n.exact)}>
      <span class="ic"><Icon name={n.icon} size={20} stroke={1.5} />{#if n.count}<span class="dot">{n.count > 9 ? '9+' : n.count}</span>{/if}</span>
      <span>{n.short}</span>
    </a>
  {/each}
  <button type="button" class:on={sheet || moreActive} aria-expanded={sheet} onclick={() => (sheet = !sheet)}>
    <span class="ic"><Icon name="menu" size={20} stroke={1.5} /></span><span>More</span>
  </button>
</nav>

<style>
  .admin {
    display: grid;
    min-height: calc(100vh - var(--header-h));
    background: var(--ivory);
  }
  .side {
    display: none;
  }
  @media (min-width: 960px) {
    .admin {
      grid-template-columns: 240px minmax(0, 1fr);
    }
    .side {
      position: sticky;
      top: var(--header-h);
      height: calc(100vh - var(--header-h));
      display: flex;
      flex-direction: column;
      gap: 16px;
      padding: 22px 14px;
      background: var(--burgundy-deep);
      color: var(--ivory);
    }
    .tabs,
    .sheet,
    .backdrop {
      display: none !important;
    }
  }
  .title {
    padding: 0 10px;
    font-family: var(--font-display);
    font-size: 1.35rem;
    color: var(--white);
  }
  .side nav {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .side nav a {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 12px;
    color: var(--ivory-70);
    font-size: 0.92rem;
    text-decoration: none;
  }
  .side nav a:hover {
    background: rgba(255, 255, 255, 0.07);
    color: var(--white);
  }
  .side nav a.active {
    background: var(--ivory);
    color: var(--burgundy);
    font-weight: 600;
  }
  .lbl {
    flex: 1;
  }
  .count {
    min-width: 22px;
    padding: 1px 7px;
    border-radius: 999px;
    background: var(--ivory);
    color: var(--burgundy);
    font-size: 0.72rem;
    font-weight: 700;
    text-align: center;
  }
  .side nav a.active .count {
    background: var(--burgundy);
    color: var(--white);
  }
  .foot {
    margin-top: auto;
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 0 10px;
    font-size: 0.85rem;
  }
  .foot a {
    color: var(--ivory-70);
  }
  .foot button {
    padding: 6px 12px;
    border: 1px solid var(--ivory-20);
    background: none;
    color: var(--ivory);
    font: inherit;
    cursor: pointer;
  }

  .content {
    min-width: 0;
    /* Normal-height numbers (the display font otherwise draws 0 like a small "o"). */
    font-variant-numeric: lining-nums;
    padding: clamp(16px, 3vw, 40px) var(--gutter) clamp(24px, 3vw, 40px);
  }
  @media (max-width: 959px) {
    .content {
      padding-bottom: calc(96px + env(safe-area-inset-bottom));
    }
  }

  /* phone tab bar */
  .tabs {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 70;
    display: flex;
    padding: 6px 4px calc(6px + env(safe-area-inset-bottom));
    background: var(--burgundy-deep);
    border-top: 1px solid var(--ivory-20);
  }
  .tabs a,
  .tabs button {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    padding: 4px 2px;
    border: 0;
    background: none;
    color: var(--ivory-70);
    font: inherit;
    font-size: 0.68rem;
    font-weight: 500;
    letter-spacing: 0.01em;
    white-space: nowrap;
    text-decoration: none !important;
    cursor: pointer;
  }
  .tabs .on {
    color: var(--white);
  }
  .tabs .on {
    font-weight: 600;
  }
  .tabs .ic {
    padding: 4px 14px;
    border-radius: 999px;
    transition: background 0.2s;
  }
  .tabs .on .ic {
    background: rgba(255, 249, 243, 0.16);
  }
  .ic {
    position: relative;
    display: inline-flex;
  }
  .dot {
    position: absolute;
    top: -4px;
    right: 2px;
    min-width: 17px;
    height: 17px;
    padding: 0 4px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: 999px;
    background: var(--ivory);
    color: var(--burgundy);
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0;
  }
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 68;
    border: 0;
    background: rgba(30, 4, 12, 0.5);
  }
  .sheet {
    position: fixed;
    left: 0;
    right: 0;
    bottom: calc(58px + env(safe-area-inset-bottom));
    z-index: 69;
    display: grid;
    gap: 14px;
    padding: 18px 16px;
    background: var(--ivory);
    border-radius: 18px 18px 0 0;
  }
  .sheet-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }
  .sheet :global(.btn) {
    min-height: 46px;
    border-radius: 12px;
    font-size: 0.92rem;
    font-weight: 600;
    letter-spacing: 0.01em;
    text-transform: none;
  }
  .sheet-grid a {
    border-radius: 12px;
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 54px;
    padding: 10px 14px;
    background: var(--white);
    border: 1px solid var(--burgundy-15);
    color: var(--charcoal);
    font-size: 0.92rem;
    font-weight: 500;
    text-decoration: none !important;
  }
  .sheet-grid a :global(svg) {
    color: var(--burgundy);
  }
  .sheet-grid a.active {
    border-color: var(--burgundy);
    color: var(--burgundy);
  }

  /* backup status bar */
  .bk {
    position: fixed;
    right: 16px;
    bottom: calc(80px + env(safe-area-inset-bottom));
    z-index: 75;
    display: flex;
    align-items: center;
    gap: 10px;
    max-width: calc(100vw - 32px);
    padding: 10px 14px;
    border-radius: 12px;
    background: var(--charcoal, #302323);
    color: var(--white);
    font-size: 0.88rem;
    box-shadow: 0 6px 24px rgba(0, 0, 0, 0.25);
  }
  @media (min-width: 960px) {
    .bk {
      bottom: 20px;
    }
  }
  .bk button {
    border: 1px solid rgba(255, 255, 255, 0.4);
    background: none;
    color: var(--white);
    border-radius: 8px;
    padding: 5px 10px;
    font: inherit;
    cursor: pointer;
    white-space: nowrap;
  }
  .bk .x {
    border: 0;
    padding: 4px 6px;
  }

  /* phone app bar */
  .appbar {
    position: sticky;
    top: 0;
    z-index: 60;
    display: flex;
    align-items: center;
    gap: 10px;
    height: 56px;
    padding: 0 12px 0 var(--gutter);
    background: var(--burgundy-deep);
    color: var(--ivory);
    box-shadow: 0 2px 10px rgba(30, 4, 12, 0.18);
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 8px;
    text-decoration: none !important;
  }
  .brand img {
    height: 34px;
    width: auto;
  }
  .tag {
    padding: 2px 8px;
    border: 1px solid var(--ivory-20);
    border-radius: 999px;
    font-size: 0.62rem;
    font-weight: 600;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--ivory);
  }
  .here {
    flex: 1;
    text-align: right;
    font-size: 0.85rem;
    color: var(--ivory-70);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .site {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 40px;
    border-radius: 999px;
    color: var(--ivory);
  }
  .site:hover {
    background: rgba(255, 255, 255, 0.08);
  }
  @media (min-width: 960px) {
    .appbar {
      display: none;
    }
  }

  /* shared admin helpers */
  .content :global(h1) {
    font-size: clamp(1.5rem, 3vw, 2.3rem);
    margin-bottom: 14px;
  }
  .content :global(.toolbar) {
    display: flex;
    gap: 10px;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 16px;
  }
  .content :global(.toolbar h1) {
    margin-bottom: 0;
  }
  .content :global(.filters) {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }
  .content :global(.filters input),
  .content :global(.filters select) {
    min-height: 40px;
    width: auto;
    padding: 6px 12px;
  }
  .content :global(.chips) {
    display: flex;
    gap: 6px;
    overflow-x: auto;
    scrollbar-width: none;
    padding-bottom: 2px;
  }
  .content :global(.chips .btn) {
    flex: none;
  }
  @media (max-width: 959px) {
    .admin {
      min-height: calc(100vh - 56px);
    }
    .content {
      padding-top: 18px;
    }
    .content :global(h1) {
      font-size: 1.75rem;
    }
    /* Calmer buttons on phones: normal case, readable size */
    .content :global(.btn) {
      min-height: 44px;
      padding: 0 16px;
      border-radius: 10px;
      font-size: 0.9rem;
      font-weight: 600;
      letter-spacing: 0.01em;
      text-transform: none;
    }
    .content :global(.btn--sm) {
      min-height: 38px;
      padding: 0 12px;
      font-size: 0.84rem;
    }
    .content :global(.card) {
      border-radius: 14px;
      box-shadow: 0 1px 4px rgba(48, 35, 35, 0.06);
    }
  }
  @media (max-width: 759px) {
    .content :global(.card) {
      padding: 16px;
    }
    .content :global(.filters) {
      width: 100%;
    }
    .content :global(.filters input[type='search']) {
      flex: 1 1 160px;
    }
    /* Tables become stacked cards on phones (cells carry data-label). */
    .content :global(.table-wrap) {
      background: none;
      border: 0;
      overflow: visible;
    }
    .content :global(table.rt),
    .content :global(table.rt tbody),
    .content :global(table.rt tr),
    .content :global(table.rt td) {
      display: block;
      width: 100%;
    }
    .content :global(table.rt thead) {
      display: none;
    }
    .content :global(table.rt tr) {
      margin-bottom: 12px;
      padding: 10px 14px;
      background: var(--white);
      border: 1px solid var(--burgundy-15);
      border-left: 3px solid var(--burgundy);
      border-radius: 12px;
      box-shadow: 0 1px 4px rgba(48, 35, 35, 0.05);
    }
    .content :global(table.rt td) {
      padding: 5px 0;
      border: 0;
    }
    /* label on the left, value on the right: half the height of label-above-value */
    .content :global(table.rt td[data-label]) {
      display: grid;
      grid-template-columns: 92px minmax(0, 1fr);
      gap: 2px 10px;
      align-items: baseline;
    }
    /* every piece of a value stays in the value column */
    .content :global(table.rt td[data-label] > *) {
      grid-column: 2;
      justify-self: start;
      max-width: 100%;
    }
    .content :global(table.rt td[data-label]::before) {
      content: attr(data-label);
      display: block;
      margin-bottom: 0;
      font-size: 0.64rem;
      font-weight: 600;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: var(--muted);
    }
    .content :global(table.rt td.hide-sm) {
      display: none;
    }
  }
</style>
