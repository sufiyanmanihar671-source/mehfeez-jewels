<script lang="ts">
  import { deserialize } from '$app/forms';
  import Seo from '$lib/components/Seo.svelte';
  import { buildDesigns, parseText, parseXlsx, templateCsv, type ImportDesign } from '$lib/productImport';
  let { data } = $props();
  const formatPrice = (n: number) => `₹${n.toLocaleString('en-IN')}`;

  let table = $state<string[][]>([]);
  let pasted = $state('');
  let fileName = $state('');
  let readError = $state('');
  // SKUs already on the website, taken when a sheet is read (so designs just added don't flip to “already there”).
  const added: string[] = [];
  let known = $state(new Set<string>());
  const designs = $derived(buildDesigns(table, data.categories, known));
  const good = $derived(designs.filter((d) => !d.errors.length));
  const bad = $derived(designs.filter((d) => d.errors.length));
  const colourCount = $derived(good.reduce((a, d) => a + d.colours.length, 0));

  type Status = { state: 'wait' | 'busy' | 'ok' | 'fail'; note?: string };
  let status = $state<Record<string, Status>>({});
  let running = $state(false);
  let finished = $state(false);
  const done = $derived(Object.values(status).filter((s) => s.state === 'ok').length);
  const failed = $derived(Object.values(status).filter((s) => s.state === 'fail').length);

  async function pickFile(e: Event) {
    const f = (e.currentTarget as HTMLInputElement).files?.[0];
    readError = '';
    finished = false;
    status = {};
    if (!f) return;
    fileName = f.name;
    known = new Set([...data.skus, ...added]);
    try {
      if (/\.xlsx$/i.test(f.name)) table = await parseXlsx(await f.arrayBuffer());
      else if (/\.xls$/i.test(f.name)) {
        readError = 'This is an old Excel file (.xls). In Excel use File › Save As › “Excel Workbook (.xlsx)” or “CSV UTF-8”, then pick it again.';
        table = [];
      } else table = parseText(await f.text());
      pasted = '';
      if (!table.length) readError = 'No rows found in this file.';
    } catch (err) {
      table = [];
      readError = err instanceof Error ? err.message : 'This file could not be read.';
    }
  }
  function usePaste() {
    readError = '';
    finished = false;
    status = {};
    fileName = '';
    known = new Set([...data.skus, ...added]);
    table = parseText(pasted);
    if (!table.length) readError = 'Nothing to read — copy the rows in Excel (Ctrl+C) and paste them in the box.';
  }
  function downloadTemplate() {
    const blob = new Blob([templateCsv(data.categories.find((c) => !c.name.includes('›'))?.name)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'mehfeez-products-template.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  async function createAll() {
    if (running || !good.length) return;
    running = true;
    finished = false;
    status = Object.fromEntries(good.map((d) => [d.sku, { state: 'wait' }]));
    for (const d of good) {
      status[d.sku] = { state: 'busy' };
      const body = new FormData();
      body.set('design', JSON.stringify({ sku: d.sku, name: d.name, categoryId: d.categoryId, material: d.material, description: d.description, colours: d.colours }));
      try {
        const res = await fetch('?/createOne', { method: 'POST', body, headers: { 'x-sveltekit-action': 'true' } });
        const r = deserialize(await res.text());
        if (r.type === 'success') {
          const p = (r.data as { problems?: number } | undefined)?.problems ?? 0;
          status[d.sku] = { state: 'ok', note: p ? 'Added — some prices/stock need a check' : 'Added' };
          added.push(d.sku);
        } else {
          const msg = r.type === 'failure' ? String((r.data as { message?: string } | undefined)?.message ?? 'Not added') : 'Not added';
          status[d.sku] = { state: 'fail', note: msg };
        }
      } catch {
        status[d.sku] = { state: 'fail', note: 'No connection — try again' };
      }
    }
    running = false;
    finished = true;
  }
  const priceText = (d: ImportDesign) => {
    const ps = d.colours.map((c) => c.price).filter((p): p is number => p !== null);
    if (!ps.length) return 'no price';
    const lo = Math.min(...ps);
    const hi = Math.max(...ps);
    return lo === hi ? formatPrice(lo) : `${formatPrice(lo)} – ${formatPrice(hi)}`;
  };
</script>

<Seo title="Bulk upload — Admin" noindex />

<p><a class="backbtn" href="/admin/products"><span class="arr">←</span> All products</a></p>
<h1>Bulk upload</h1>
<p class="muted lead">Add many designs at once from Excel — one row for each colour. They are saved as <b>drafts</b>; add photos next, then publish.</p>

<section class="card step">
  <span class="num">1</span>
  <div>
    <h2>Fill the Excel sheet</h2>
    <p class="muted">One row per colour. Repeat the same SKU, name and category on every colour of a design.</p>
    <div class="tbl-wrap">
      <table class="demo">
        <thead><tr><th>SKU</th><th>Design name</th><th>Category</th><th>Colour</th><th>Selling price</th><th>Cost price</th><th>Stock</th></tr></thead>
        <tbody>
          <tr><td>MJ-BR-101</td><td>Kundan Bridal Set</td><td>Bridal Jewellery</td><td>Ruby Red</td><td>1250</td><td>800</td><td>20</td></tr>
          <tr><td>MJ-BR-101</td><td>Kundan Bridal Set</td><td>Bridal Jewellery</td><td>White</td><td>1250</td><td>800</td><td>15</td></tr>
          <tr><td>MJ-BR-102</td><td>Polki Choker</td><td>Choker Sets</td><td>Pink</td><td>950</td><td>600</td><td>10</td></tr>
        </tbody>
      </table>
    </div>
    <p class="muted small">Material and Description columns are optional. Category must match a name in Admin › Categories (for a subcategory: <i>Main › Sub</i>).</p>
    <button class="btn btn--outline" type="button" onclick={downloadTemplate}>⬇ Download blank Excel sheet</button>
  </div>
</section>

<section class="card step">
  <span class="num">2</span>
  <div class="grow">
    <h2>Upload it</h2>
    <label class="drop">
      <input type="file" accept=".xlsx,.csv,.txt,text/csv" onchange={pickFile} />
      <span>📄 {fileName ? `Picked: ${fileName} — tap to change` : 'Choose the Excel file (.xlsx or .csv)'}</span>
    </label>
    <details class="paste">
      <summary>Or copy–paste the rows from Excel</summary>
      <textarea bind:value={pasted} rows="6" placeholder="In Excel: select the rows (with the heading row) → Ctrl+C → paste here"></textarea>
      <button class="btn btn--sm" type="button" onclick={usePaste} disabled={!pasted.trim()}>Read pasted rows</button>
    </details>
    {#if readError}<div class="alert alert--error">{readError}</div>{/if}
  </div>
</section>

{#if designs.length}
  <section class="card step">
    <span class="num">3</span>
    <div class="grow">
      <h2>Check and add</h2>
      <p class="summary">
        <b>{good.length}</b> design{good.length === 1 ? '' : 's'} ready · <b>{colourCount}</b> colours
        {#if bad.length}· <span class="red"><b>{bad.length}</b> with a problem (skipped — fix in Excel and upload again)</span>{/if}
      </p>
      <ul class="list">
        {#each [...bad, ...good] as d (d.sku + d.rows[0])}
          {@const s = status[d.sku]}
          <li class:err={d.errors.length} class:ok={s?.state === 'ok'} class:fail={s?.state === 'fail'}>
            <div class="top">
              <strong>{d.sku || '(no SKU)'} · {d.name || '(no name)'}</strong>
              <span class="muted small">{d.category || 'No category'} · {priceText(d)}</span>
              {#if s}<span class="st st-{s.state}">{s.state === 'wait' ? 'Waiting' : s.state === 'busy' ? 'Adding…' : s.state === 'ok' ? `✓ ${s.note}` : `✗ ${s.note}`}</span>{/if}
            </div>
            <div class="cols">
              {#each d.colours as c (c.name)}<span class="chip">{c.name} · {c.price === null ? 'no price' : formatPrice(c.price)} · {c.qty} pcs</span>{/each}
            </div>
            {#each d.errors as e (e)}<p class="e">⚠ {e}</p>{/each}
          </li>
        {/each}
      </ul>
      {#if !finished}
        <div class="go">
          <button class="btn" type="button" disabled={running || !good.length} onclick={createAll}>
            {running ? `Adding ${done + failed + 1} of ${good.length}…` : `Add ${good.length} design${good.length === 1 ? '' : 's'} as drafts`}
          </button>
          {#if running}<span class="muted small">Keep this page open until it finishes.</span>{/if}
        </div>
      {:else}
        <div class="alert {failed ? 'alert--error' : 'alert--success'}">
          {done} design{done === 1 ? '' : 's'} added as drafts{failed ? ` · ${failed} not added (see ✗ above)` : ''}.
        </div>
        <a class="btn" href="/admin/products/photos">📷 Next: add photos →</a>
      {/if}
    </div>
  </section>
{/if}

<style>
  .lead { margin-bottom: 16px; }
  .step { display: grid; grid-template-columns: 34px minmax(0, 1fr); gap: 12px; margin-bottom: 14px; }
  .step h2 { font-size: 1.2rem; margin: 2px 0 6px; }
  .num { width: 30px; height: 30px; border-radius: 50%; background: var(--burgundy); color: #fff; display: grid; place-items: center; font-weight: 700; }
  .grow { display: grid; gap: 10px; min-width: 0; }
  .step > div { min-width: 0; }
  .tbl-wrap { overflow-x: auto; margin: 8px 0; }
  .demo { font-size: 0.8rem; min-width: 560px; }
  .demo th, .demo td { padding: 6px 8px; white-space: nowrap; }
  .small { font-size: 0.8rem; }
  .drop { display: block; padding: 16px; border: 2px dashed rgba(101, 13, 38, 0.35); border-radius: 12px; background: #fdf8f9; text-align: center; cursor: pointer; font-weight: 600; color: var(--burgundy); }
  .drop input { display: block; margin: 0 auto 6px; max-width: 100%; }
  .paste summary { cursor: pointer; color: var(--burgundy); font-weight: 600; font-size: 0.9rem; }
  .paste textarea { width: 100%; margin: 8px 0; font-family: ui-monospace, monospace; font-size: 0.8rem; }
  .summary { margin: 0; }
  .red { color: #a3122b; }
  .list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; max-height: 60vh; overflow: auto; }
  .list li { padding: 10px 12px; border: 1px solid rgba(48, 35, 35, 0.12); border-radius: 10px; background: #fff; }
  .list li.err { border-color: #e3a1ad; background: #fff6f7; }
  .list li.ok { border-color: #9fd0ae; background: #f4fbf6; }
  .list li.fail { border-color: #e3a1ad; }
  .top { display: flex; flex-wrap: wrap; gap: 4px 10px; align-items: baseline; }
  .st { margin-left: auto; font-size: 0.8rem; font-weight: 600; }
  .st-ok { color: #1d6b38; }
  .st-fail { color: #a3122b; }
  .st-busy { color: var(--burgundy); }
  .cols { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 6px; }
  .chip { padding: 1px 8px; border: 1px solid rgba(48, 35, 35, 0.15); border-radius: 999px; font-size: 0.76rem; background: #fff; }
  .e { margin: 6px 0 0; font-size: 0.82rem; color: #a3122b; font-weight: 600; }
  .go { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
</style>
