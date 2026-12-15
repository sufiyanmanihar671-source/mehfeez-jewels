<script lang="ts">
  import { enhance } from '$app/forms';
  import { tick } from 'svelte';
  import Seo from '$lib/components/Seo.svelte';
  import { compressImages } from '$lib/compress';
  import type { Category } from '$lib/types';
  let { data, form } = $props();

  let editing = $state<Category | 'new' | null>(null);
  const cur = $derived(editing && editing !== 'new' ? editing : null);
  let parent = $state('');
  let preview = $state('');
  let uploading = $state('');
  let editorEl = $state<HTMLElement>();

  const mains = $derived(data.all.filter((c) => !c.parent_id));
  // Quick search: a main category shows if it or one of its subcategories matches.
  let q = $state('');
  const term = $derived(q.trim().toLowerCase());
  const hit = (c: Category) => c.name.toLowerCase().includes(term) || c.slug.includes(term);
  const shown = $derived(term ? mains.filter((m) => hit(m) || subsOf(m.id).some(hit)) : mains);
  const subsShown = (m: Category) => (term && !hit(m) ? subsOf(m.id).filter(hit) : subsOf(m.id));
  const subsOf = (id: string) => data.all.filter((c) => c.parent_id === id);
  const count = (id: string) => data.productCounts[id] ?? 0;
  const total = (id: string) => count(id) + subsOf(id).reduce((a, s) => a + count(s.id), 0);
  const noPhoto = $derived(data.all.filter((c) => c.is_active && !c.image_url).length);
  const hasSubs = $derived(!!cur && subsOf(cur.id).length > 0);

  async function open(c: Category | 'new', parentId = '') {
    editing = c;
    parent = c === 'new' ? parentId : (c.parent_id ?? '');
    preview = c === 'new' ? '' : (c.image_url ?? '');
    await tick();
    editorEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    editorEl?.querySelector<HTMLInputElement>('#c-name')?.focus({ preventScroll: true });
  }
  function showPreview(e: Event) {
    const f = (e.currentTarget as HTMLInputElement).files?.[0];
    if (f) preview = URL.createObjectURL(f);
  }
  const mainName = (id: string) => mains.find((m) => m.id === id)?.name ?? '';
</script>

<Seo title="Categories — Admin" noindex />

<div class="toolbar">
  <div>
    <h1>Categories</h1>
    <p class="muted sub">Main categories and the subcategories inside them.</p>
  </div>
  <button class="btn btn--sm" onclick={() => open('new')}>+ Add category</button>
</div>

<details class="card how">
  <summary>How categories work</summary>
  <ol>
    <li><strong>Category</strong> = a main group, e.g. <em>Necklace Sets</em>, <em>Earrings</em>.</li>
    <li><strong>Subcategory</strong> = a smaller group inside it, e.g. <em>Earrings → Jhumka</em>, <em>Earrings → Studs</em>. Tap <strong>+ Add subcategory</strong> on a category.</li>
    <li>A category <strong>with</strong> subcategories shows photo boxes on the website: “All …” (every design) and one per subcategory. Put its products in a subcategory.</li>
    <li>A category <strong>without</strong> subcategories shows its products directly.</li>
    <li>Buyers see them in the website menu, the Discover button on phones, the homepage boxes and the Categories page — in the order shown here (▲ ▼ move one step, “⤒ Top” moves it to first place).</li>
    <li>Give each one a <strong>photo</strong>. <strong>Hide</strong> takes it off the website without deleting anything.</li>
  </ol>
</details>

{#if form?.message}<div class="alert alert--error">{form.message}</div>{/if}
{#if form?.saved}<div class="alert alert--success">Saved.</div>{/if}
{#if form?.photo}<div class="alert alert--success">Photo added.</div>{/if}
{#if form?.deleted}<div class="alert alert--success">Deleted. Its products are kept and now have no category.</div>{/if}
{#if noPhoto}
  <p class="tip">📷 <strong>{noPhoto}</strong> {noPhoto === 1 ? 'has' : 'have'} no photo yet — tap <strong>Add photo</strong>.</p>
{/if}

{#if editing}
  {#key editing}
    <form
      bind:this={editorEl}
      class="card editor"
      method="POST"
      action="?/save"
      enctype="multipart/form-data"
      use:enhance={() => async ({ result, update }) => {
        await update();
        if (result.type === 'success') editing = null;
      }}
    >
      <h2>{cur ? `Edit “${cur.name}”` : parent ? `New subcategory in “${mainName(parent)}”` : 'New category'}</h2>
      {#if cur}<input type="hidden" name="id" value={cur.id} />{/if}

      <div class="field">
        <label for="c-name">Name *</label>
        <input id="c-name" name="name" required value={cur?.name ?? ''} placeholder={parent ? 'e.g. Jhumka' : 'e.g. Earrings'} />
        {#if form?.errors?.name}<span class="field-error">{form.errors.name}</span>{/if}
      </div>

      <div class="field">
        <label for="c-parent">Where does it go?</label>
        {#if hasSubs}
          <input type="hidden" name="parent_id" value="" />
          <p class="fixed">Main category <span class="hint">(it has subcategories, so it stays a main category)</span></p>
        {:else}
          <select id="c-parent" name="parent_id" bind:value={parent}>
            <option value="">Main category</option>
            {#each mains.filter((m) => m.id !== cur?.id) as m (m.id)}
              <option value={m.id}>Subcategory of {m.name}</option>
            {/each}
          </select>
        {/if}
      </div>

      <div class="field">
        <span class="lbl">Photo</span>
        <div class="photo">
          <div class="ph">{#if preview}<img src={preview} alt="" />{:else}<span>No photo</span>{/if}</div>
          <div>
            <label class="btn btn--sm btn--outline file">
              {preview ? 'Change photo' : 'Choose photo'}
              <input name="image" type="file" accept="image/jpeg,image/png,image/webp,image/avif" use:compressImages onchange={showPreview} />
            </label>
            <p class="hint">A square or upright photo of one piece works best.</p>
            {#if cur?.image_url}<label class="checkbox"><input type="checkbox" name="remove_image" /> Remove this photo</label>{/if}
          </div>
        </div>
      </div>

      <label class="checkbox"><input type="checkbox" name="is_active" checked={cur?.is_active ?? true} /> Show on the website</label>

      <details class="more">
        <summary>More options (optional)</summary>
        <div class="field">
          <label for="c-desc">Description</label>
          <textarea id="c-desc" name="description" rows="2" placeholder="One line shown on the category page">{cur?.description ?? ''}</textarea>
        </div>
        <div class="form-grid form-grid--2">
          <div class="field">
            <label for="c-slug">Web address</label>
            <input id="c-slug" name="slug" value={cur?.slug ?? ''} placeholder="made from the name" />
            <span class="hint">mehfeezjewels.com/categories/<em>this-part</em></span>
            {#if form?.errors?.slug}<span class="field-error">{form.errors.slug}</span>{/if}
          </div>
          <div class="field">
            <label for="c-order">Position</label>
            <input id="c-order" name="sort_order" type="number" min="0" value={cur?.sort_order ?? (parent ? subsOf(parent).length + 1 : mains.length + 1)} />
            <span class="hint">Smaller number = shown first (or use ▲ ▼ on the list).</span>
          </div>
        </div>
      </details>

      <div class="row">
        <button class="btn" type="submit">Save</button>
        <button class="btn btn--outline" type="button" onclick={() => (editing = null)}>Cancel</button>
      </div>
    </form>
    {#if cur}
      <form
        class="del"
        method="POST"
        action="?/delete"
        use:enhance={({ cancel }) => {
          const subs = subsOf(cur.id).length;
          const msg = `Delete “${cur.name}” for ever? Its ${count(cur.id)} product(s) are kept but will have no category.${subs ? ` Its ${subs} subcategories become main categories.` : ''}`;
          if (!confirm(msg)) return cancel();
          return async ({ update }) => {
            await update();
            editing = null;
          };
        }}
      >
        <input type="hidden" name="id" value={cur.id} />
        <button class="linkbtn" type="submit">Delete</button>
        <span class="hint">Tip: use “Hide” instead if you may need it again.</span>
      </form>
    {/if}
  {/key}
{/if}

{#snippet tools(c: Category, siblings: Category[])}
  {@const i = siblings.indexOf(c)}
  <div class="acts">
    <button class="btn btn--sm" onclick={() => open(c)}>Edit</button>
    {#if !c.image_url}
      <form data-photo={c.id} method="POST" action="?/photo" enctype="multipart/form-data" use:enhance={() => async ({ update }) => { await update(); uploading = ''; }}>
        <input type="hidden" name="id" value={c.id} />
        <label class="btn btn--sm btn--outline file" class:busy={uploading === c.id}>
          {uploading === c.id ? 'Uploading…' : 'Add photo'}
          <input
            name="image"
            type="file"
            accept="image/jpeg,image/png,image/webp,image/avif"
            use:compressImages={{ onbusy: (b) => (b ? (uploading = c.id) : document.querySelector<HTMLFormElement>(`form[data-photo="${c.id}"]`)?.requestSubmit()) }}
          />
        </label>
      </form>
    {/if}
    <form method="POST" action="?/toggle" use:enhance>
      <input type="hidden" name="id" value={c.id} />
      <input type="hidden" name="show" value={c.is_active ? '0' : '1'} />
      <button class="btn btn--sm btn--outline" type="submit">{c.is_active ? 'Hide' : 'Show'}</button>
    </form>
    <span class="ord">
      <form method="POST" action="?/move" use:enhance><input type="hidden" name="id" value={c.id} /><input type="hidden" name="dir" value="top" /><button class="top" disabled={i === 0} aria-label={`Move ${c.name} to the top`} title="Move to the top">⤒ Top</button></form>
      <form method="POST" action="?/move" use:enhance><input type="hidden" name="id" value={c.id} /><input type="hidden" name="dir" value="up" /><button disabled={i === 0} aria-label={`Move ${c.name} up`}>▲</button></form>
      <form method="POST" action="?/move" use:enhance><input type="hidden" name="id" value={c.id} /><input type="hidden" name="dir" value="down" /><button disabled={i === siblings.length - 1} aria-label={`Move ${c.name} down`}>▼</button></form>
    </span>
  </div>
{/snippet}

{#snippet thumb(c: Category)}
  {@const img = c.image_url || data.fallback[c.id]}
  <div class="thumb">
    {#if img}<img src={img} alt="" loading="lazy" />{:else}<span>No photo</span>{/if}
    {#if !c.image_url && data.fallback[c.id]}<em class="from">product photo</em>{/if}
  </div>
{/snippet}

{#if data.all.length}
  <div class="find">
    <input type="search" bind:value={q} placeholder="Search a category or subcategory…" aria-label="Search categories" />
    {#if term}<span class="muted">{shown.length} found</span>{/if}
  </div>
{/if}

<div class="list">
  {#each shown as m (m.id)}
    {@const subs = subsOf(m.id)}
    <section class="group" class:off={!m.is_active}>
      <article class="cat">
        {@render thumb(m)}
        <div class="body">
          <h2>{m.name}</h2>
          <p class="meta">
            <a href={`/admin/products?category=${m.id}`}>{total(m.id)} product{total(m.id) === 1 ? '' : 's'}</a>
            {#if subs.length}· {subs.length} subcategor{subs.length === 1 ? 'y' : 'ies'}{/if}
            · {#if m.is_active}<span class="live">On website</span>{:else}<span class="hid">Hidden</span>{/if}
          </p>
          {#if subs.length && count(m.id)}
            <p class="warn">
              ⚠️ <a href={`/admin/products?category=${m.id}`}>{count(m.id)} product{count(m.id) === 1 ? ' is' : 's are'}</a> directly in {m.name}, not in a subcategory — buyers find {count(m.id) === 1 ? 'it' : 'them'} only under “All {m.name}”. Edit and choose a subcategory.
            </p>
          {/if}
          {@render tools(m, mains)}
        </div>
      </article>

      <div class="subs">
        {#each subsShown(m) as s (s.id)}
          <article class="cat small" class:off={!s.is_active}>
            {@render thumb(s)}
            <div class="body">
              <h3>{s.name}</h3>
              <p class="meta">
                <a href={`/admin/products?category=${s.id}`}>{count(s.id)} product{count(s.id) === 1 ? '' : 's'}</a>
                · {#if s.is_active}<span class="live">On website</span>{:else}<span class="hid">Hidden</span>{/if}
              </p>
              {@render tools(s, subs)}
            </div>
          </article>
        {/each}
        <button class="addsub" onclick={() => open('new', m.id)}>+ Add subcategory in {m.name}</button>
      </div>
    </section>
  {:else}
    <p class="muted">{term ? `Nothing matches “${q}”.` : 'No categories yet — tap “+ Add category”.'}</p>
  {/each}
</div>

<style>
  .toolbar { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  .sub { margin-top: 2px; }
  .how { margin: 14px 0; padding: 12px 16px; }
  .how summary { cursor: pointer; font-weight: 700; color: var(--burgundy-deep, #650d26); }
  .how ol { margin: 10px 0 2px 18px; display: grid; gap: 6px; font-size: 0.95rem; }
  .tip { background: var(--cream, #f8f1e9); border-radius: 10px; padding: 10px 14px; margin: 10px 0 16px; }

  .editor { margin: 0 0 16px; display: grid; gap: 14px; scroll-margin-top: 90px; }
  .editor h2 { font-size: 1.4rem; }
  .lbl { font-size: 0.78rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; margin-bottom: 8px; display: block; }
  .fixed { margin: 0; }
  .photo { display: flex; gap: 14px; align-items: center; flex-wrap: wrap; }
  .ph { width: 96px; height: 120px; border-radius: 10px; overflow: hidden; background: var(--cream, #f8f1e9); display: grid; place-items: center; color: var(--text-muted, #756666); font-size: 0.8rem; flex: none; }
  .ph img { width: 100%; height: 100%; object-fit: cover; }
  .file { position: relative; overflow: hidden; cursor: pointer; }
  .file input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
  .file.busy { opacity: 0.6; pointer-events: none; }
  .more summary { cursor: pointer; color: var(--burgundy-deep, #650d26); font-weight: 600; margin-bottom: 10px; }
  .more .field { margin-bottom: 12px; }
  .row { display: flex; gap: 8px; flex-wrap: wrap; }
  .del { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin: -6px 0 20px; }
  .linkbtn { background: none; border: 0; padding: 0; color: #a3122b; text-decoration: underline; cursor: pointer; font: inherit; }

  .find { position: sticky; top: var(--header-h, 0px); z-index: 5; display: flex; gap: 10px; align-items: center; margin: 6px 0 0; padding: 8px 0; background: var(--ivory); }
  .find input { flex: 1; min-height: 46px; border-radius: 999px; padding: 0 18px; }
  @media (max-width: 959px) { .find { top: 56px; } }
  .list { display: grid; grid-template-columns: repeat(auto-fill, minmax(360px, 1fr)); gap: 14px; margin-top: 18px; align-items: start; }
  .group { background: var(--white); border: 1px solid var(--line, #e8dccf); border-radius: 14px; padding: 10px; }
  .cat { display: flex; gap: 12px; }
  .off > .cat:first-child, .cat.off { opacity: 0.6; }
  .thumb { position: relative; width: 84px; height: 104px; flex: none; border-radius: 10px; overflow: hidden; background: var(--cream, #f8f1e9); display: grid; place-items: center; color: var(--text-muted, #756666); font-size: 0.75rem; text-align: center; }
  .small .thumb { width: 52px; height: 64px; font-size: 0.62rem; }
  .thumb img { width: 100%; height: 100%; object-fit: cover; }
  .from { position: absolute; left: 0; right: 0; bottom: 0; background: rgba(48, 35, 35, 0.6); color: #fff; font-size: 0.6rem; font-style: normal; padding: 2px 0; }
  .body { min-width: 0; flex: 1; display: grid; align-content: start; gap: 4px; }
  .body h2 { font-size: 1.3rem; margin: 0; }
  .body h3 { font-size: 1rem; margin: 0; font-family: inherit; font-weight: 600; }
  .meta { font-size: 0.85rem; color: var(--text-muted, #756666); }
  .meta a { color: inherit; text-decoration: underline; }
  .live { color: #1d7a3e; font-weight: 600; }
  .warn { font-size: 0.85rem; background: #fff4e5; color: #7a4a00; border-radius: 8px; padding: 6px 10px; margin: 2px 0; }
  .warn a { color: inherit; font-weight: 700; text-decoration: underline; }
  .hid { color: #a3122b; font-weight: 600; }
  .acts { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; margin-top: 4px; }
  .acts form { display: contents; }
  .ord { display: inline-flex; gap: 4px; margin-left: auto; }
  .ord form { display: inline; }
  .ord button { border: 1px solid var(--charcoal-15); background: var(--white); border-radius: 8px; cursor: pointer; width: 34px; height: 34px; color: var(--burgundy); }
  .ord button:disabled { opacity: 0.3; cursor: default; }
  .ord button.top { width: auto; padding: 0 10px; font: inherit; font-size: 0.82rem; font-weight: 600; }

  .subs { margin: 10px 0 0 22px; padding-left: 12px; border-left: 2px solid var(--cream, #f1e6da); display: grid; gap: 10px; }
  .addsub { justify-self: start; background: none; border: 1px dashed var(--burgundy, #650d26); color: var(--burgundy-deep, #650d26); border-radius: 999px; padding: 7px 14px; cursor: pointer; font: inherit; font-size: 0.88rem; }
  .addsub:hover { background: var(--cream, #f8f1e9); }
  @media (max-width: 600px) {
    .list { grid-template-columns: 1fr; }
    .subs { margin-left: 8px; }
  }
</style>
