<script lang="ts">
  import { enhance } from '$app/forms';
  import { tick } from 'svelte';
  import Seo from '$lib/components/Seo.svelte';
  import { compressImages } from '$lib/compress';
  import type { Category } from '$lib/types';
  let { data, form } = $props();

  let editing = $state<Category | 'new' | null>(null);
  const cur = $derived(editing && editing !== 'new' ? editing : null);
  let group = $state<'type' | 'style'>('type');
  let preview = $state('');
  let uploading = $state('');
  let editorEl = $state<HTMLElement>();

  const groupOf = (c: Category) => (c.category_group === 'style' ? 'style' : 'type');
  const sections = $derived([
    { key: 'type' as const, title: 'Categories', note: 'The kind of jewellery — Necklace Sets, Earrings, Bangles…', items: data.all.filter((c) => groupOf(c) === 'type') },
    { key: 'style' as const, title: 'Styles', note: 'The look — American Diamond, Victorian, Heritage…', items: data.all.filter((c) => groupOf(c) === 'style') }
  ]);
  const noPhoto = $derived(data.all.filter((c) => c.is_active && !c.image_url).length);

  async function open(c: Category | 'new', g: 'type' | 'style' = 'type') {
    editing = c;
    group = c === 'new' ? g : groupOf(c);
    preview = c === 'new' ? '' : (c.image_url ?? '');
    await tick();
    editorEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    editorEl?.querySelector<HTMLInputElement>('#c-name')?.focus({ preventScroll: true });
  }
  function showPreview(e: Event) {
    const f = (e.currentTarget as HTMLInputElement).files?.[0];
    if (f) preview = URL.createObjectURL(f);
  }
</script>

<Seo title="Categories — Admin" noindex />

<div class="toolbar">
  <div>
    <h1>Categories</h1>
    <p class="muted sub">How buyers browse your designs on the website.</p>
  </div>
  <button class="btn btn--sm" onclick={() => open('new')}>+ Add category</button>
</div>

<details class="card how">
  <summary>How categories work</summary>
  <ol>
    <li><strong>Categories</strong> are the kind of jewellery (Necklace Sets, Earrings…). <strong>Styles</strong> are the look (American Diamond, Victorian…).</li>
    <li>Each product is put in one of them — choose it on the product page under “Category”.</li>
    <li>Buyers see them in the <strong>Discover</strong> menu, the <strong>homepage</strong> category boxes and the <strong>All categories</strong> page — in the order shown here (use ▲ ▼).</li>
    <li>Give each one a <strong>photo</strong>. Without one, a product photo from that category is used; with no products, only the name shows.</li>
    <li><strong>Hide</strong> takes it off the website without deleting anything.</li>
  </ol>
</details>

{#if form?.message}<div class="alert alert--error">{form.message}</div>{/if}
{#if form?.saved}<div class="alert alert--success">Category saved.</div>{/if}
{#if form?.photo}<div class="alert alert--success">Photo added.</div>{/if}
{#if form?.deleted}<div class="alert alert--success">Category deleted. Its products are kept and now have no category.</div>{/if}
{#if noPhoto}
  <p class="tip">📷 <strong>{noPhoto}</strong> of your categories {noPhoto === 1 ? 'has' : 'have'} no photo yet — tap <strong>Add photo</strong> on a card.</p>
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
      <h2>{cur ? `Edit “${cur.name}”` : 'New category'}</h2>
      {#if cur}<input type="hidden" name="id" value={cur.id} />{/if}

      <div class="field">
        <label for="c-name">Name *</label>
        <input id="c-name" name="name" required value={cur?.name ?? ''} placeholder="e.g. Necklace Sets" />
        {#if form?.errors?.name}<span class="field-error">{form.errors.name}</span>{/if}
      </div>

      <fieldset class="field">
        <legend>What is it?</legend>
        <div class="choice">
          <label class:on={group === 'type'}>
            <input type="radio" name="category_group" value="type" bind:group />
            <strong>Category</strong>
            <span>Kind of jewellery — Necklace Sets, Earrings, Bangles</span>
          </label>
          <label class:on={group === 'style'}>
            <input type="radio" name="category_group" value="style" bind:group />
            <strong>Style</strong>
            <span>The look — American Diamond, Victorian, Heritage</span>
          </label>
        </div>
      </fieldset>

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
            <input id="c-order" name="sort_order" type="number" min="0" value={cur?.sort_order ?? data.all.length + 1} />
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
          if (!confirm(`Delete “${cur.name}” for ever? Its ${data.productCounts[cur.id] ?? 0} product(s) are kept but will have no category.`)) return cancel();
          return async ({ update }) => {
            await update();
            editing = null;
          };
        }}
      >
        <input type="hidden" name="id" value={cur.id} />
        <button class="linkbtn" type="submit">Delete this category</button>
        <span class="hint">Tip: use “Hide” instead if you may need it again.</span>
      </form>
    {/if}
  {/key}
{/if}

{#each sections as sec (sec.key)}
  <section class="sec">
    <div class="sec-h">
      <div>
        <h2>{sec.title} <span class="count">{sec.items.length}</span></h2>
        <p class="muted">{sec.note}</p>
      </div>
      <button class="btn btn--sm btn--outline" onclick={() => open('new', sec.key)}>+ Add {sec.key === 'style' ? 'style' : 'category'}</button>
    </div>

    <div class="grid">
      {#each sec.items as c (c.id)}
        {@const i = data.all.indexOf(c)}
        {@const img = c.image_url || data.fallback[c.id]}
        <article class="cat" class:off={!c.is_active}>
          <div class="thumb">
            {#if img}<img src={img} alt="" loading="lazy" />{:else}<span>No photo</span>{/if}
            {#if !c.image_url && data.fallback[c.id]}<em class="from">product photo</em>{/if}
          </div>
          <div class="body">
            <h3>{c.name}</h3>
            <p class="meta">
              <a href={`/admin/products?category=${c.id}`}>{data.productCounts[c.id] ?? 0} product{(data.productCounts[c.id] ?? 0) === 1 ? '' : 's'}</a>
              · {#if c.is_active}<span class="live">On website</span>{:else}<span class="hid">Hidden</span>{/if}
            </p>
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
                <form method="POST" action="?/move" use:enhance><input type="hidden" name="id" value={c.id} /><input type="hidden" name="dir" value="up" /><button disabled={i === 0} aria-label={`Move ${c.name} up`}>▲</button></form>
                <form method="POST" action="?/move" use:enhance><input type="hidden" name="id" value={c.id} /><input type="hidden" name="dir" value="down" /><button disabled={i === data.all.length - 1} aria-label={`Move ${c.name} down`}>▼</button></form>
              </span>
            </div>
          </div>
        </article>
      {:else}
        <p class="muted empty">None yet — tap “+ Add {sec.key === 'style' ? 'style' : 'category'}”.</p>
      {/each}
    </div>
  </section>
{/each}

<style>
  .toolbar { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  .sub { margin-top: 2px; }
  .how { margin: 14px 0; padding: 12px 16px; }
  .how summary { cursor: pointer; font-weight: 700; color: var(--burgundy-deep, #650d26); }
  .how ol { margin: 10px 0 2px 18px; display: grid; gap: 6px; font-size: 0.95rem; }
  .tip { background: var(--cream, #f8f1e9); border-radius: 10px; padding: 10px 14px; margin: 10px 0 16px; }

  .editor { margin: 0 0 16px; display: grid; gap: 14px; scroll-margin-top: 90px; }
  .editor h2 { font-size: 1.4rem; }
  fieldset.field { border: 0; padding: 0; margin: 0; }
  legend, .lbl { font-size: 0.78rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; margin-bottom: 8px; display: block; }
  .choice { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .choice label { text-transform: none; letter-spacing: normal; font-weight: 400; font-size: 1rem; margin: 0; border: 1.5px solid var(--charcoal-15); border-radius: 12px; padding: 12px 14px; cursor: pointer; display: grid; gap: 2px; position: relative; background: var(--white); }
  .choice label.on { border-color: var(--burgundy, #650d26); background: var(--cream, #f8f1e9); }
  .choice input { position: absolute; opacity: 0; pointer-events: none; }
  .choice strong { font-size: 1rem; }
  .choice span { font-size: 0.85rem; line-height: 1.35; color: var(--text-muted, #756666); }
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

  .sec { margin-top: 26px; }
  .sec-h { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; flex-wrap: wrap; margin-bottom: 12px; }
  .sec-h h2 { font-size: 1.5rem; margin: 0; }
  .count { display: inline-block; font-size: 0.8rem; font-family: var(--font-sans, inherit); background: var(--cream, #f8f1e9); color: var(--burgundy-deep, #650d26); border-radius: 999px; padding: 2px 9px; vertical-align: middle; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 12px; }
  .cat { display: flex; gap: 12px; background: var(--white); border: 1px solid var(--line, #e8dccf); border-radius: 14px; padding: 10px; }
  .cat.off { opacity: 0.6; }
  .thumb { position: relative; width: 84px; height: 104px; flex: none; border-radius: 10px; overflow: hidden; background: var(--cream, #f8f1e9); display: grid; place-items: center; color: var(--text-muted, #756666); font-size: 0.75rem; text-align: center; }
  .thumb img { width: 100%; height: 100%; object-fit: cover; }
  .from { position: absolute; left: 0; right: 0; bottom: 0; background: rgba(48, 35, 35, 0.6); color: #fff; font-size: 0.62rem; font-style: normal; padding: 2px 0; }
  .body { min-width: 0; flex: 1; display: grid; align-content: start; gap: 4px; }
  .body h3 { font-size: 1.1rem; margin: 0; }
  .meta { font-size: 0.85rem; color: var(--text-muted, #756666); }
  .meta a { color: inherit; text-decoration: underline; }
  .live { color: #1d7a3e; font-weight: 600; }
  .hid { color: #a3122b; font-weight: 600; }
  .acts { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; margin-top: 4px; }
  .acts form { display: contents; }
  .ord { display: inline-flex; gap: 4px; margin-left: auto; }
  .ord form { display: inline; }
  .ord button { border: 1px solid var(--charcoal-15); background: var(--white); border-radius: 8px; cursor: pointer; width: 34px; height: 34px; color: var(--burgundy); }
  .ord button:disabled { opacity: 0.3; cursor: default; }
  .empty { padding: 8px 0; }
  @media (max-width: 600px) {
    .grid { grid-template-columns: 1fr; }
    .choice { grid-template-columns: 1fr; }
  }
</style>
