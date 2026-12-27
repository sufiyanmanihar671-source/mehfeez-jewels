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

<p class="back"><a class="backbtn" href={`/admin/khata/${data.party.id}`}><span class="arr">←</span> {data.party.name}</a></p>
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
            <span class="bt"><strong>Bill No. {b.no}</strong><span class="bd">{formatDate(b.date)}</span></span>
            <span class="bc">{b.count} item{b.count === 1 ? '' : 's'}</span>
          </summary>
          <div class="thead" aria-hidden="true"><span>Sr. · Colour</span><span>With customer</span><span>Came back</span></div>
          {#each b.designs as d, di (d.design)}
            <div class="design">
              <div class="dname"><span class="sr">{di + 1}</span>{d.design}</div>
              {#each d.lines as l (l.id)}
                <div class="row" class:on={Number(qty[l.id]) > 0} class:bad={over(l)}>
                  <span class="cname">{l.colour ?? (l.unit === 'kg' ? 'Weight' : 'Pieces')}</span>
                  <span class="left"><b>{n(l.left)}</b> {l.unit}<span class="wc">&nbsp;with customer</span><button class="all" type="button" onclick={() => (qty[l.id] = String(l.left))}>All</button></span>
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
                      placeholder="0"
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
      <div class="go">
        <button class="btn" type="submit" disabled={busy || total <= 0 || data.lines.some(over)}>{busy ? 'Saving…' : 'Save return'}</button>
        {#if total <= 0}<span class="note">Write how many came back to save</span>{/if}
      </div>
    </div>
  </form>
{:else}
  <div class="card"><p class="muted">Nothing is with this customer right now — there is no goods to return.</p></div>
{/if}

<style>
  .back { margin: 0 0 14px; }
  .sub { margin: -6px 0 14px; }
  .ret { display: grid; gap: 14px; max-width: 860px; }
  .date { max-width: 220px; }
  .hint { margin: 0; color: var(--ink, #302323); font-weight: 500; }
  .bills { display: grid; gap: 12px; }
  .bill { border: 1px solid rgba(101, 13, 38, 0.18); border-radius: 12px; background: #fff; overflow: hidden; }
  .bill summary { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 13px 16px; cursor: pointer; list-style: none; background: #fff; }
  .bill summary::-webkit-details-marker { display: none; }
  .bill summary::before { content: '▸'; color: var(--burgundy); font-size: 1rem; width: 14px; }
  .bill[open] summary::before { content: '▾'; }
  .bill[open] summary { background: var(--burgundy); color: #fff; }
  .bill[open] summary::before, .bill[open] .bd, .bill[open] .bc { color: #fff; }
  .bt { flex: 1; display: flex; align-items: baseline; gap: 10px; font-size: 1.02rem; }
  .bd { color: #5c4a4a; font-size: 0.9rem; }
  .bc { font-size: 0.82rem; font-weight: 600; color: var(--burgundy); padding: 2px 10px; border-radius: 999px; border: 1px solid currentColor; }
  .thead, .row { display: grid; grid-template-columns: minmax(0, 1fr) 170px 110px; gap: 4px 14px; align-items: center; }
  .thead { padding: 8px 16px; font-size: 0.7rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #5c4a4a; background: var(--cream, #f8f1e9); }
  .thead span:nth-child(2) { text-align: right; }
  .design { padding: 10px 16px 8px; border-top: 1px solid rgba(48, 35, 35, 0.1); }
  .dname { font-weight: 700; font-size: 0.95rem; color: var(--ink, #302323); margin-bottom: 4px; }
  .row { padding: 6px 8px; margin: 0 -8px; border-radius: 8px; }
  .row.on { background: #fbf3f5; }
  .row.bad { background: #fff3f3; }
  .cname { font-size: 0.95rem; color: var(--ink, #302323); padding-left: 10px; }
  .sr { display: inline-block; min-width: 26px; margin-right: 6px; color: var(--burgundy); font-weight: 700; }
  .left { text-align: right; font-size: 0.92rem; color: var(--ink, #302323); white-space: nowrap; }
  .left b { font-size: 1rem; }
  .wc { display: none; }
  .all { margin-left: 10px; padding: 3px 10px; border: 1px solid var(--burgundy); border-radius: 999px; background: #fff; color: var(--burgundy); font: inherit; font-size: 0.76rem; font-weight: 600; cursor: pointer; }
  .all:hover { background: var(--burgundy); color: #fff; }
  .qbox input { width: 100%; min-height: 40px; padding: 4px 12px; text-align: center; font-size: 1rem; font-weight: 700; color: var(--ink, #302323); border: 1.5px solid rgba(48, 35, 35, 0.25); border-radius: 8px; background: #fff; }
  .qbox input:focus { border-color: var(--burgundy); outline: none; box-shadow: 0 0 0 3px rgba(101, 13, 38, 0.12); }
  .row.on input { border-color: var(--burgundy); }
  .row.bad input { border-color: #a3122b; background: #fff5f5; }
  .err { grid-column: 1 / -1; font-size: 0.78rem; font-weight: 600; color: #a3122b; padding-left: 10px; }
  .foot { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; border-top: 1px solid rgba(48, 35, 35, 0.12); padding-top: 14px; }
  .tot { display: grid; }
  .tot .muted { color: #5c4a4a; }
  .tot strong { font-size: 1.6rem; color: var(--burgundy); font-variant-numeric: tabular-nums lining-nums; }
  .go { display: grid; justify-items: end; gap: 4px; }
  .note { font-size: 0.78rem; color: #5c4a4a; }
  @media (max-width: 600px) {
    .thead { display: none; }
    .row { grid-template-columns: minmax(0, 1fr) 84px; }
    .left { grid-column: 1; grid-row: 2; text-align: left; padding-left: 10px; font-size: 0.82rem; }
    .wc { display: inline; }
    .qbox { grid-column: 2; grid-row: 1 / span 2; }
    .go, .foot .btn { width: 100%; justify-items: stretch; }
    .note { text-align: center; }
  }
</style>
