<script lang="ts">
  import { goto } from '$app/navigation';
  import Seo from '$lib/components/Seo.svelte';
  import { MONTHS } from '$lib/salesReport';
  import { enhance } from '$app/forms';
  let { data, form } = $props();
  const kg = (n: number) => `${Math.round(n * 1000) / 1000} kg`;
  // Whole rupees, Indian grouping (₹10,47,500) — paise are not needed in a report.
  const formatPrice = (n: number) => `${n < 0 ? '− ' : ''}₹${Math.abs(Math.round(n)).toLocaleString('en-IN')}`;

  const periodName = $derived(data.month ? `${MONTHS[data.month - 1]} ${data.year}` : `Year ${data.year}`);
  const whoName = $derived(data.partyName || 'All customers');
  const s = $derived(data.summary);
  // How much of what was billed (after returns) in this period has come in.
  const collected = $derived(s.sales - s.returns > 0 ? Math.round((s.received / (s.sales - s.returns)) * 100) : null);
  const sum = <K extends 'sales' | 'returns' | 'received' | 'bills' | 'profit' | 'kgSales' | 'kgQty' | 'noCostSales'>(rows: Record<K, number>[], k: K) => rows.reduce((a, r) => a + r[k], 0);
  const maxMonth = $derived(Math.max(1, ...data.months.map((m) => Math.max(m.sales, m.received))));
  const future = (m: number) => data.year > data.current || (data.year === data.current && m > data.thisMonth);
  const quiet = (m: (typeof data.months)[number]) => future(m.month) && !m.sales && !m.received && !m.returns;
  const pct = (n: number | null) => (n === null ? '–' : `${n}%`);

  function link(p: { year?: number; month?: number; party?: string }) {
    const q = new URLSearchParams();
    const y = p.year ?? data.year;
    const m = p.month ?? data.month;
    const party = p.party ?? data.party;
    if (y !== data.current) q.set('year', String(y));
    if (m) q.set('month', String(m));
    if (party) q.set('party', party);
    const t = q.toString();
    return `/admin/khata/report${t ? `?${t}` : ''}`;
  }
  const change = (p: { year?: number; month?: number; party?: string }) => goto(link(p), { keepFocus: true, noScroll: true });

  // Excel download (CSV opens in Excel): summary, month by month, customer-wise, year by year.
  function download() {
    const q = (v: string | number | null) => {
      const t = String(v ?? '');
      return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
    };
    const line = (...c: (string | number | null)[]) => c.map(q).join(',');
    const out = [
      line('Mehfeez Jewels — Sales report'),
      line('Period', periodName),
      line('Customer', whoName),
      line('Made on', data.today),
      '',
      line('Opening baaki', 'Sales', 'Bills', 'Kg sales', 'Kg sold', 'Sales without profit', 'Returns', 'Received', 'Profit', 'Profit margin %', 'Closing baaki'),
      line(s.opening, s.sales, s.bills, s.kgSales, s.kgQty, s.noCostSales, s.returns, s.received, Math.round(s.profit), s.margin, s.closing),
      '',
      line(`Month by month ${data.year}`),
      line('Month', 'Bills', 'Sales', 'Kg sales', 'Kg sold', 'Sales without profit', 'Returns', 'Received', 'Profit', 'Baaki at month end'),
      ...data.months.map((m) => line(m.name, m.bills, m.sales, m.kgSales, m.kgQty, m.noCostSales, m.returns, m.received, Math.round(m.profit), m.closing)),
      line('Total', sum(data.months, 'bills'), sum(data.months, 'sales'), sum(data.months, 'returns'), sum(data.months, 'received'), Math.round(sum(data.months, 'profit')), data.months[11].closing),
      '',
      line(`Customer-wise — ${periodName}`),
      line('Customer', 'City', 'Opening baaki', 'Bills', 'Sales', 'Returns', 'Received', 'Profit margin %', 'Profit', 'Closing baaki'),
      ...data.customers.map((c) => line(c.name, c.city, c.opening, c.bills, c.sales, c.returns, c.received, c.margin, Math.round(c.profit), c.closing)),
      '',
      line('Year by year'),
      line('Year', 'Bills', 'Sales', 'Kg sales', 'Kg sold', 'Sales without profit', 'Returns', 'Received', 'Profit', 'Baaki at year end'),
      ...data.years.map((y) => line(y.year, y.bills, y.sales, y.kgSales, y.kgQty, y.noCostSales, y.returns, y.received, Math.round(y.profit), y.closing))
    ];
    const blob = new Blob(['\ufeff' + out.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `sales-report-${data.year}${data.month ? `-${String(data.month).padStart(2, '0')}` : ''}${data.partyName ? `-${data.partyName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : ''}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
</script>

<Seo title={`Sales report — ${periodName}`} noindex />

<p class="back no-print"><a class="backbtn" href="/admin/khata"><span class="arr">←</span> Udhaar khata</a></p>

<header class="head">
  <div>
    <p class="eyebrow">Udhaar khata · Sales report</p>
    <h1>{periodName}</h1>
    <p class="muted who">{whoName}{data.partyName ? '' : ` · ${data.customers.length} with activity`}</p>
  </div>
  <div class="acts no-print">
    <button class="btn btn--sm btn--outline" type="button" onclick={download}>Download Excel</button>
    <button class="btn btn--sm" type="button" onclick={() => window.print()}>Print / PDF</button>
  </div>
</header>

<div class="filters card no-print">
  <div class="field">
    <label for="f-year">Year</label>
    <select id="f-year" value={data.year} onchange={(e) => change({ year: Number(e.currentTarget.value) })}>
      {#each data.yearList as y (y)}<option value={y}>{y}</option>{/each}
    </select>
  </div>
  <div class="field">
    <label for="f-month">Month</label>
    <select id="f-month" value={data.month} onchange={(e) => change({ month: Number(e.currentTarget.value) })}>
      <option value={0}>Whole year</option>
      {#each MONTHS as name, i (name)}<option value={i + 1}>{name}</option>{/each}
    </select>
  </div>
  <div class="field grow">
    <label for="f-party">Customer</label>
    <select id="f-party" value={data.party} onchange={(e) => change({ party: e.currentTarget.value })}>
      <option value="">All customers</option>
      {#each data.parties as p (p.id)}<option value={p.id}>{p.name}{p.city ? ` · ${p.city}` : ''}</option>{/each}
    </select>
  </div>
  {#if data.month || data.party || data.year !== data.current}
    <a class="reset" href="/admin/khata/report">Reset</a>
  {/if}
</div>

<section class="kpis">
  <div class="kpi">
    <span class="l">Opening baaki</span>
    <span class="v">{formatPrice(s.opening)}</span>
    <span class="h">on 1 {data.month ? MONTHS[data.month - 1] : 'January'} {data.year}</span>
  </div>
  <div class="kpi">
    <span class="l">Sales</span>
    <span class="v">{formatPrice(s.sales)}</span>
    <span class="h">{s.bills} {s.bills === 1 ? 'bill' : 'bills'}</span>
  </div>
  <div class="kpi">
    <span class="l">Goods returns</span>
    <span class="v">{s.returns ? formatPrice(-s.returns) : formatPrice(0)}</span>
    <span class="h">came back</span>
  </div>
  <div class="kpi ok">
    <span class="l">Payment received</span>
    <span class="v">{formatPrice(s.received)}</span>
    <span class="h">{collected === null ? 'money in' : `${collected}% of net sales`}</span>
  </div>
  <div class="kpi">
    <span class="l">Kg sales</span>
    <span class="v">{formatPrice(s.kgSales)}</span>
    <span class="h">{s.kgQty ? `${kg(s.kgQty)} · ` : ''}in sales · no profit counted</span>
  </div>
  <div class="kpi">
    <span class="l">Sales without profit</span>
    <span class="v">{formatPrice(s.noCostSales)}</span>
    <span class="h">items without the Profit tick</span>
  </div>
  <div class="kpi gain">
    <span class="l">Profit</span>
    <span class="v">{formatPrice(s.profit)}</span>
    <span class="h">on bills of this period{s.margin === null ? '' : ` · ${s.margin}% margin`}</span>
  </div>
  <div class="kpi main">
    <span class="l">Closing baaki</span>
    <span class="v">{formatPrice(s.closing)}</span>
    <span class="h">still to receive at period end</span>
  </div>
</section>
<p class="formula muted">Opening baaki + Sales − Returns − Received = Closing baaki. Profit is counted as soon as a bill is made (goods returned take it off). Piece items use the cost price in Products, or the margin below; kg items and “Cost not known” items count no profit.</p>
<form class="margin no-print" method="POST" action="?/margin" use:enhance={() => async ({ update }) => update({ reset: false })}>
  <label for="pw">Profit tick starts on for items named</label>
  <input id="pw" class="words" name="words" maxlength="300" value={data.profitWords} placeholder="necklace" />
  <label for="mg">at</label>
  <span class="mgin"><input id="mg" name="margin" type="number" inputmode="decimal" min="0" max="95" step="0.5" value={data.margin} /> % margin</span>
  <button class="btn btn--sm btn--outline" type="submit">Save</button>
  <span class="muted small">Each bill item has a <b>Profit</b> tick — ticked items count profit (cost price in Products, or this margin), the rest is sales only. Items with these words (comma separated) start ticked on a new bill; older bills without ticks follow these words.</span>
  {#if form?.marginSaved}<span class="ok">Saved</span>{/if}
  {#if form?.marginError}<span class="err">{form.marginError}</span>{/if}
</form>

<section class="card block">
  <div class="bhead">
    <h2>Month by month · {data.year}</h2>
    <span class="legend no-print"><i class="sw sales"></i>Sales <i class="sw recv"></i>Received</span>
  </div>
  <div class="scroll">
    <table class="rep">
      <thead>
        <tr><th>Month</th><th class="n">Bills</th><th class="n">Sales</th><th class="n">Kg sales</th><th class="n">No-profit sales</th><th class="n">Returns</th><th class="n">Received</th><th class="n">Profit</th><th class="n">Baaki at month end</th></tr>
      </thead>
      <tbody>
        {#each data.months as m (m.month)}
          <tr class:sel={data.month === m.month} class:dim={quiet(m)}>
            <td>
              <a href={link({ month: m.month })}>{m.name}</a>
              {#if m.sales || m.received}
                <span class="bars no-print" aria-hidden="true">
                  <i class="sales" style={`width:${(m.sales / maxMonth) * 100}%`}></i>
                  <i class="recv" style={`width:${(m.received / maxMonth) * 100}%`}></i>
                </span>
              {/if}
            </td>
            <td class="n">{m.bills || '–'}</td>
            <td class="n">{m.sales ? formatPrice(m.sales) : '–'}</td>
            <td class="n">{m.kgSales ? formatPrice(m.kgSales) : '–'}{#if m.kgQty}<span class="sub2">{kg(m.kgQty)}</span>{/if}</td>
            <td class="n">{m.noCostSales ? formatPrice(m.noCostSales) : '–'}</td>
            <td class="n">{m.returns ? formatPrice(m.returns) : '–'}</td>
            <td class="n">{m.received ? formatPrice(m.received) : '–'}</td>
            <td class="n gain">{m.profit ? formatPrice(m.profit) : '–'}</td>
            <td class="n b">{quiet(m) ? '' : formatPrice(m.closing)}</td>
          </tr>
        {/each}
      </tbody>
      <tfoot>
        <tr><th>Total {data.year}</th><th class="n">{sum(data.months, 'bills')}</th><th class="n">{formatPrice(sum(data.months, 'sales'))}</th><th class="n">{formatPrice(sum(data.months, 'kgSales'))}</th><th class="n">{formatPrice(sum(data.months, 'noCostSales'))}</th><th class="n">{formatPrice(sum(data.months, 'returns'))}</th><th class="n">{formatPrice(sum(data.months, 'received'))}</th><th class="n">{formatPrice(sum(data.months, 'profit'))}</th><th class="n">{formatPrice(data.months[11].closing)}</th></tr>
      </tfoot>
    </table>
  </div>
</section>

<section class="card block">
  <div class="bhead"><h2>Customer-wise · {periodName}</h2><span class="muted small">Highest baaki first</span></div>
  {#if data.customers.length}
    <div class="scroll">
      <table class="rep">
        <thead>
          <tr><th>Customer</th><th class="n">Opening</th><th class="n">Bills</th><th class="n">Sales</th><th class="n">Returns</th><th class="n">Received</th><th class="n">Margin</th><th class="n">Profit</th><th class="n">Closing baaki</th></tr>
        </thead>
        <tbody>
          {#each data.customers as c (c.id)}
            <tr>
              <td>
                <a href={`/admin/khata/${c.id}`}>{c.name}</a>
                {#if c.city}<span class="city">{c.city}</span>{/if}
              </td>
              <td class="n">{formatPrice(c.opening)}</td>
              <td class="n">{c.bills || '–'}</td>
              <td class="n">{c.sales ? formatPrice(c.sales) : '–'}</td>
              <td class="n">{c.returns ? formatPrice(c.returns) : '–'}</td>
              <td class="n">{c.received ? formatPrice(c.received) : '–'}</td>
              <td class="n">{pct(c.margin)}</td>
              <td class="n gain">{c.profit ? formatPrice(c.profit) : '–'}</td>
              <td class="n b" class:due={c.closing > 0} class:adv={c.closing < 0}>{formatPrice(c.closing)}</td>
            </tr>
          {/each}
        </tbody>
        <tfoot>
          <tr><th>Total</th><th class="n">{formatPrice(s.opening)}</th><th class="n">{s.bills}</th><th class="n">{formatPrice(s.sales)}</th><th class="n">{formatPrice(s.returns)}</th><th class="n">{formatPrice(s.received)}</th><th class="n">{pct(s.margin)}</th><th class="n">{formatPrice(s.profit)}</th><th class="n">{formatPrice(s.closing)}</th></tr>
        </tfoot>
      </table>
    </div>
    <p class="muted small note">Minus baaki = advance (the customer has paid more than billed).</p>
  {:else}
    <p class="empty">No bills, payments or baaki in this period.</p>
  {/if}
</section>

<section class="card block">
  <div class="bhead"><h2>Year by year</h2>{#if data.partyName}<span class="muted small">{data.partyName}</span>{/if}</div>
  <div class="scroll">
    <table class="rep">
      <thead>
        <tr><th>Year</th><th class="n">Bills</th><th class="n">Sales</th><th class="n">Kg sales</th><th class="n">No-profit sales</th><th class="n">Returns</th><th class="n">Received</th><th class="n">Profit</th><th class="n">Baaki at year end</th></tr>
      </thead>
      <tbody>
        {#each data.years as y (y.year)}
          <tr class:sel={!data.month && data.year === y.year}>
            <td><a href={link({ year: y.year, month: 0 })}>{y.year}</a></td>
            <td class="n">{y.bills || '–'}</td>
            <td class="n">{y.sales ? formatPrice(y.sales) : '–'}</td>
            <td class="n">{y.kgSales ? formatPrice(y.kgSales) : '–'}{#if y.kgQty}<span class="sub2">{kg(y.kgQty)}</span>{/if}</td>
            <td class="n">{y.noCostSales ? formatPrice(y.noCostSales) : '–'}</td>
            <td class="n">{y.returns ? formatPrice(y.returns) : '–'}</td>
            <td class="n">{y.received ? formatPrice(y.received) : '–'}</td>
            <td class="n gain">{y.profit ? formatPrice(y.profit) : '–'}</td>
            <td class="n b">{formatPrice(y.closing)}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>

<p class="muted small foot">Credit billing only (cancelled bills, payments and returns are not counted). GST invoices are separate. Made on {data.today}.</p>

<style>
  .back { margin: 0 0 14px; }
  .head { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px 18px; flex-wrap: wrap; margin-bottom: 14px; }
  .eyebrow { margin: 0; font-size: 0.72rem; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; color: var(--burgundy); }
  .head h1 { margin: 4px 0 2px; }
  .who { margin: 0; }
  .acts { display: flex; gap: 8px; flex-wrap: wrap; }

  .filters { display: flex; gap: 10px 14px; align-items: flex-end; flex-wrap: wrap; padding: 14px 16px; margin-bottom: 16px; }
  .filters .field { margin: 0; min-width: 130px; }
  .filters .grow { flex: 1 1 220px; }
  .filters select { min-height: 42px; }
  .reset { padding-bottom: 10px; font-size: 0.88rem; }

  .kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
  .margin { display: flex; align-items: center; gap: 8px 12px; flex-wrap: wrap; margin: -8px 2px 18px; padding: 10px 12px; border: 1px dashed rgba(101, 13, 38, 0.3); border-radius: 10px; background: #fbf7f2; font-size: 0.88rem; }
  .margin label { font-weight: 600; color: var(--burgundy); }
  .mgin { display: inline-flex; align-items: center; gap: 4px; }
  .margin .words { width: 200px; min-height: 36px; padding: 4px 8px; border-radius: 8px; }
  .mgin input { width: 80px; min-height: 36px; padding: 4px 8px; border-radius: 8px; }
  .margin .ok { color: #1f6b3a; font-weight: 600; }
  .margin .err { color: #a3122b; font-weight: 600; }
  .sub2 { display: block; font-size: 0.74rem; color: var(--muted, #756666); font-weight: 400; }
  .kpi { display: grid; gap: 4px; align-content: start; padding: 14px 16px; border: 1px solid var(--charcoal-08); border-radius: 14px; background: var(--white); }
  .kpi .l { font-size: 0.7rem; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--muted, #756666); }
  .kpi .v { font-size: 1.3rem; font-weight: 700; color: #302323; font-variant-numeric: tabular-nums lining-nums; white-space: nowrap; }
  .kpi .h { font-size: 0.78rem; color: var(--muted, #756666); }
  .kpi.ok .v { color: #1f6b3a; }
  .kpi.gain { background: #fbf3f5; border-color: rgba(101, 13, 38, 0.25); }
  .kpi.gain .v, .rep td.gain { color: var(--burgundy); }
  .rep td.gain { font-weight: 600; }
  .kpi.main { grid-column: 1 / -1; grid-template-columns: auto 1fr; align-items: center; gap: 2px 18px; background: var(--burgundy); border-color: var(--burgundy); }
  .kpi.main .v { grid-row: span 2; grid-column: 2; justify-self: end; font-size: 1.6rem; }
  .kpi.main .l, .kpi.main .h { color: rgba(255, 249, 243, 0.8); }
  .kpi.main .v { color: #fff9f3; }
  .formula { margin: 8px 2px 18px; font-size: 0.8rem; }

  .block { padding: 16px; margin-bottom: 16px; }
  .bhead { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; }
  .bhead h2 { margin: 0; font-size: 1.15rem; }
  .legend { display: inline-flex; align-items: center; gap: 6px; font-size: 0.78rem; color: var(--muted, #756666); }
  .sw { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-left: 6px; }
  .sw.sales, .bars .sales { background: var(--burgundy); }
  .sw.recv, .bars .recv { background: #c9a1ab; }

  .scroll { overflow-x: auto; -webkit-overflow-scrolling: touch; }
  .rep { width: 100%; border-collapse: collapse; font-size: 0.9rem; font-variant-numeric: tabular-nums lining-nums; }
  .rep th, .rep td { padding: 9px 8px; text-align: left; border-bottom: 1px solid var(--charcoal-08); white-space: nowrap; }
  .rep thead th { white-space: normal; line-height: 1.25; vertical-align: bottom; }
  .rep thead th { font-size: 0.68rem; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--muted, #756666); background: var(--cream, #f8f1e9); }
  .rep .n { text-align: right; }
  .rep .b { font-weight: 700; }
  .rep tbody tr:hover { background: #fdf8f4; }
  .rep tr.sel { background: #fbf0f3; }
  .rep tr.sel td:first-child { box-shadow: inset 3px 0 0 var(--burgundy); }
  .rep tr.dim td { color: #b3a7a7; }
  .rep tfoot th { border-top: 2px solid var(--burgundy); border-bottom: 0; font-weight: 700; color: var(--burgundy); background: #fdf8f4; }
  .rep a { font-weight: 600; text-decoration: none; }
  .rep a:hover { text-decoration: underline; }
  .city { display: block; font-size: 0.76rem; color: var(--muted, #756666); }
  .due { color: var(--burgundy); }
  .adv { color: #1f6b3a; }
  .bars { display: grid; gap: 2px; width: 110px; margin-top: 4px; }
  .bars i { display: block; height: 4px; border-radius: 2px; min-width: 2px; }
  .note { margin: 8px 2px 0; }
  .empty { margin: 0; padding: 16px; text-align: center; color: var(--muted, #756666); border: 1px dashed var(--charcoal-15, #ddd); border-radius: 10px; }
  .foot { margin: 4px 2px 0; }
  .small { font-size: 0.8rem; }

  @media (max-width: 900px) {
    .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  @media (max-width: 560px) {
    .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .kpi .v { font-size: 1.1rem; }
    .kpi.main .v { font-size: 1.3rem; }
  }
  @media (max-width: 560px) {
    .rep { font-size: 0.84rem; }
    .rep th, .rep td { padding: 8px 8px; }
    .bars { width: 80px; }
  }
  @media print {
    :global(.appbar), :global(.side), :global(.tabs), :global(.pub-head), :global(.bk), :global(.toast), :global(.topbar), .no-print { display: none !important; }
    :global(.admin) { display: block !important; min-height: 0 !important; background: #fff !important; }
    :global(.content) { padding: 0 !important; }
    .kpis { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
    .kpi { padding: 8px 10px; border-radius: 8px; }
    .kpi .v { font-size: 11pt; }
    .block { border: 0; padding: 0; box-shadow: none; margin-bottom: 12px; break-inside: avoid; }
    .rep { font-size: 8.5pt; }
    .rep th, .rep td { padding: 4px 6px; }
    .rep tr.dim { display: none; }
    .kpi.main, .rep thead th, .rep tfoot th { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }
</style>
