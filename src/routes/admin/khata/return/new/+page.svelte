<script lang="ts">
  import { enhance } from '$app/forms';
  import { untrack } from 'svelte';
  import Seo from '$lib/components/Seo.svelte';
  import { formatDate, formatPrice } from '$lib/format';
  import { splitDescription } from '$lib/khataGroups';
  let { data, form } = $props();
  // Start values (after a failed save, keep what was typed).
  const start = untrack(() => {
    const typed = (form?.entered ?? {}) as Record<string, string>;
    return Object.fromEntries(data.lines.map((l) => [l.id, typed[l.id] ?? ''])) as Record<string, string>;
  });
  let qty = $state<Record<string, string>>(start);
  let busy = $state(false);
  const n = (v: number) => (Number.isInteger(v) ? String(v) : String(Math.round(v * 1000) / 1000));
  const total = $derived(Math.round(data.lines.reduce((a, l) => a + (Number(qty[l.id]) || 0) * l.rate, 0)));
  const over = (l: (typeof data.lines)[number]) => Number(qty[l.id]) > l.left;
  type L = (typeof data.lines)[number];
  // Bills (newest first) → designs → colour lines.
  const bills = $derived.by(() => {
    const m = new Map<string, { no: string; date: string; designs: Map<string, { design: string; lines: (L & { colour: string | null })[] }> }>();
    for (const l of data.lines) {
      const b = m.get(l.bill_no) ?? { no: l.bill_no, date: l.bill_date, designs: new Map() };
      const sp = splitDescription(l.description);
      const key = sp.design ?? l.description;
      const d = b.designs.get(key) ?? { design: key, lines: [] };
      d.lines.push({ ...l, colour: sp.colour });
      b.designs.set(key, d);
      m.set(l.bill_no, b);
    }
    return [...m.values()]
      .sort((a, b) => b.date.localeCompare(a.date) || Number(b.no) - Number(a.no))
      .map((b) => ({ ...b, designs: [...b.designs.values()], count: [...b.designs.values()].reduce((a, d) => a + d.lines.length, 0) }));
  });
  const billTyped = (no: string) => data.lines.some((l) => l.bill_no === no && Number(qty[l.id]) > 0);
</script>

<Seo title={`Goods return — ${data.party.name}`} noindex />

<p class="back"><a href={`/admin/khata/${data.party.id}`}>← {data.party.name}</a></p>
<h1>Goods return</h1>
<p class="muted sub">Write only the quantity that came back. The rest is worked out for you: the balance goes down and catalogue stock goes back up.</p>

{#if form?.message}<div class="alert alert--error">{form.message}</div>{/if}

{#if data.lines.length}
  <form
    class="card ret"
    method="POST"
    action={`?/create&party=${data.party.id}`}
    use:enhance={() => {
      busy = true;
      return async ({ update }) => {
        await update({ reset: false });
        busy = false;
      };
    }}
  >
    <div class="field date">
      <label for="r-date">Return date *</label>
      <input id="r-date" name="return_date" type="date" required value={data.today} />
    </div>

    <p class="hint">Open the bill the goods came from, then write how many came back.</p>
    <div class="bills">
      {#each bills as b, bi (b.no)}
        <details class="bill" open={bi === 0 || billTyped(b.no)}>
          <summary>
            <span><strong>Bill No. {b.no}</strong> <span class="muted">· {formatDate(b.date)}</span></span>
            <span class="muted small">{b.count} item{b.count === 1 ? '' : 's'} with customer</span>
          </summary>
          {#each b.designs as d (d.design)}
            <div class="design">
              <div class="dname">{d.design}</div>
              {#each d.lines as l (l.id)}
                <div class="row" class:on={Number(qty[l.id]) > 0} class:bad={over(l)}>
                  <span class="cname">{l.colour ?? (l.unit === 'kg' ? 'Weight' : 'Pieces')}</span>
                  <span class="left">{n(l.left)} {l.unit} with customer</span>
                  <span class="qbox">
                    <input type="hidden" name="item_id" value={l.id} />
                    <input
                      id={`q-${l.id}`}
                      name="item_qty"
                      type="number"
                      inputmode="decimal"
                      min="0"
                      max={l.left}
                      step={l.unit === 'kg' ? '0.001' : '1'}
                      bind:value={qty[l.id]}
                      placeholder="Back"
                      aria-label={`${d.design} ${l.colour ?? ''} came back (${l.unit})`}
                    />
                  </span>
                  {#if over(l)}<span class="err">Only {n(l.left)} {l.unit} is with the customer</span>{/if}
                </div>
              {/each}
            </div>
          {/each}
        </details>
      {/each}
    </div>

    <div class="field">
      <label for="r-notes">Note (optional)</label>
      <input id="r-notes" name="notes" placeholder="e.g. Unsold pieces, good condition" />
    </div>

    <div class="foot">
      <div class="tot"><span class="muted">Return value (comes off the balance)</span><strong>{formatPrice(total)}</strong></div>
      <button class="btn" type="submit" disabled={busy || total <= 0 || data.lines.some(over)}>{busy ? 'Saving…' : 'Save return'}</button>
    </div>
  </form>
{:else}
  <div class="card"><p class="muted">Nothing is with this customer right now — there is no goods to return.</p></div>
{/if}

<style>
  .back { margin: 0 0 6px; font-size: 0.9rem; }
  .sub { margin: -6px 0 14px; }
  .ret { display: grid; gap: 14px; }
  .date { max-width: 220px; }
  .hint { margin: 0; }
  .bills { display: grid; gap: 10px; }
  .bill { border: 1px solid var(--charcoal-08); border-radius: 12px; background: var(--white); overflow: hidden; }
  .bill summary { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; padding: 12px 14px; cursor: pointer; background: var(--cream, #f8f1e9); list-style: none; }
  .bill summary::-webkit-details-marker { display: none; }
  .bill summary::before { content: '▸'; color: var(--burgundy); margin-right: 6px; }
  .bill[open] summary::before { content: '▾'; }
  .bill summary > span:first-child { flex: 1; }
  .small { font-size: 0.8rem; }
  .design { padding: 8px 14px 10px; border-top: 1px solid var(--charcoal-08); }
  .dname { font-weight: 600; font-size: 0.92rem; margin-bottom: 4px; }
  .row { display: grid; grid-template-columns: minmax(0, 1fr) auto 110px; gap: 4px 12px; align-items: center; padding: 5px 0 5px 14px; border-left: 3px solid transparent; }
  .row.on { border-left-color: var(--burgundy); }
  .row.bad { border-left-color: #a3122b; }
  .cname { font-size: 0.92rem; }
  .left { font-size: 0.82rem; color: var(--muted, #756666); white-space: nowrap; }
  .qbox input { min-height: 38px; padding: 4px 10px; text-align: right; border-radius: 8px; }
  .row.bad input { border-color: #a3122b; background: #fff5f5; }
  .err { grid-column: 1 / -1; font-size: 0.76rem; font-weight: 600; color: #a3122b; }
  .foot { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; border-top: 1px solid var(--charcoal-08); padding-top: 12px; }
  .tot { display: grid; }
  .tot strong { font-size: 1.6rem; color: var(--burgundy); font-variant-numeric: tabular-nums lining-nums; }
  @media (max-width: 600px) {
    .row { grid-template-columns: minmax(0, 1fr) 90px; }
    .left { grid-column: 1; grid-row: 2; }
    .qbox { grid-column: 2; grid-row: 1 / span 2; }
    .foot .btn { width: 100%; }
  }
</style>
