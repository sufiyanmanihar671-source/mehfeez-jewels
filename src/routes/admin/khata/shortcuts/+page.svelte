<script lang="ts">
  import { enhance } from '$app/forms';
  import Seo from '$lib/components/Seo.svelte';
  let { data, form } = $props();
  let editing = $state('');
</script>

<Seo title="Bill shortcuts — Admin" noindex />

<p class="back"><a class="backbtn" href="/admin/khata/bill/new"><span class="arr">←</span> New bill</a></p>
<h1>Bill shortcuts</h1>
<p class="muted sub">In a bill's item box, type a code and press space — it turns into the full name. Codes can be joined: <b>mk ns</b> → <b>Moissanite Kundan Necklace Set</b>.</p>

{#if form?.message}<div class="alert alert--error">{form.message}</div>{/if}
{#if form?.saved}<div class="alert alert--success">Shortcut “{form.saved}” saved.</div>{/if}
{#if form?.removed}<div class="alert alert--success">Shortcut “{form.removed}” deleted.</div>{/if}

<form class="card add" method="POST" action="?/save" use:enhance>
  <h2>+ Add shortcut</h2>
  <div class="row">
    <div class="field code"><label for="n-code">Code</label><input id="n-code" name="code" required maxlength="10" placeholder="e.g. ks" autocomplete="off" /></div>
    <div class="field grow"><label for="n-name">Full name</label><input id="n-name" name="name" required maxlength="80" placeholder="e.g. Kundan Set" autocomplete="off" /></div>
    <button class="btn" type="submit">Add</button>
  </div>
</form>

<section class="card list">
  <table>
    <thead><tr><th>Code</th><th>Becomes</th><th></th></tr></thead>
    <tbody>
      {#each data.shortcuts as s (s.code)}
        <tr>
          {#if editing === s.code}
            <td colspan="3">
              <form class="row" method="POST" action="?/save" use:enhance={() => async ({ update }) => { await update(); editing = ''; }}>
                <input type="hidden" name="old" value={s.code} />
                <div class="field code"><input name="code" value={s.code} required maxlength="10" aria-label="Code" /></div>
                <div class="field grow"><input name="name" value={s.name} required maxlength="80" aria-label="Full name" /></div>
                <button class="btn btn--sm" type="submit">Save</button>
                <button class="btn btn--sm btn--outline" type="button" onclick={() => (editing = '')}>Cancel</button>
              </form>
            </td>
          {:else}
            <td><span class="code-chip">{s.code}</span></td>
            <td>{s.name}</td>
            <td class="acts">
              <button class="linkbtn" type="button" onclick={() => (editing = s.code)}>Edit</button>
              <form method="POST" action="?/remove" use:enhance={({ cancel }) => { if (!confirm(`Delete the shortcut “${s.code}”?`)) cancel(); }}>
                <input type="hidden" name="code" value={s.code} />
                <button class="linkbtn del" type="submit">Delete</button>
              </form>
            </td>
          {/if}
        </tr>
      {:else}
        <tr><td colspan="3" class="muted">No shortcuts yet — add one above.</td></tr>
      {/each}
    </tbody>
  </table>
</section>

<style>
  .back { margin: 0 0 14px; }
  .sub { margin: -6px 0 14px; }
  .add { padding: 16px; margin-bottom: 14px; }
  .add h2 { margin: 0 0 10px; font-size: 1.1rem; }
  .row { display: flex; gap: 10px; align-items: flex-end; flex-wrap: wrap; }
  .row .field { margin: 0; }
  .code { width: 120px; }
  .grow { flex: 1 1 220px; }
  .list { padding: 8px 16px; }
  table { width: 100%; border-collapse: collapse; }
  th, td { padding: 10px 8px; text-align: left; border-bottom: 1px solid var(--charcoal-08); }
  th { font-size: 0.7rem; letter-spacing: 0.1em; text-transform: uppercase; color: var(--muted, #756666); }
  .code-chip { display: inline-block; min-width: 36px; padding: 2px 10px; border-radius: 6px; background: #fbf3f5; border: 1px solid rgba(101, 13, 38, 0.25); color: var(--burgundy); font-weight: 700; text-align: center; }
  .acts { display: flex; gap: 14px; justify-content: flex-end; }
  .acts form { display: inline; }
  .linkbtn { background: none; border: 0; padding: 0; color: var(--burgundy); text-decoration: underline; cursor: pointer; font: inherit; }
  .linkbtn.del { color: #a3122b; }
</style>
