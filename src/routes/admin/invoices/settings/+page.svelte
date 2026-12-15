<script lang="ts">
  import { enhance } from '$app/forms';
  import Seo from '$lib/components/Seo.svelte';
  let { data, form } = $props();
  const s = $derived(data.current ?? {});
  const v = $derived((form?.values as Record<string, any>) ?? s);
  const e = $derived((form?.errors ?? {}) as Record<string, string>);
</script>

<Seo title="Bill details — Admin" noindex />

<p><a class="backbtn" href="/admin/invoices"><span class="arr">←</span> All invoices</a></p>
<h1>Bill details</h1>
<p class="muted">These are printed on every invoice. Only admins can see them here; they are not shown on the website.</p>
{#if form?.message}<div class="alert alert--error">{form.message}</div>{/if}
{#if form?.saved}<div class="alert alert--success">Saved. New and old bills will show these details.</div>{/if}

<div class="wrap">
  <form class="card" method="POST" action="?/save" novalidate use:enhance={() => async ({ update }) => update({ reset: false })}>
    <h2>Bank account</h2>
    <div class="form-grid">
      <div class="field">
        <label for="bn">Bank name</label>
        <input id="bn" name="bank_name" value={v.bank_name ?? ''} />
        {#if e.bank_name}<span class="field-error">{e.bank_name}</span>{/if}
      </div>
      <div class="field">
        <label for="bb">Branch <span class="opt">(optional)</span></label>
        <input id="bb" name="bank_branch" value={v.bank_branch ?? ''} />
      </div>
      <div class="field">
        <label for="ba">Account number</label>
        <input id="ba" name="bank_account_no" inputmode="numeric" value={v.bank_account_no ?? ''} aria-invalid={!!e.bank_account_no} />
        {#if e.bank_account_no}<span class="field-error">{e.bank_account_no}</span>{/if}
      </div>
      <div class="field">
        <label for="bi">IFSC code</label>
        <input id="bi" name="bank_ifsc" autocapitalize="characters" maxlength="11" value={v.bank_ifsc ?? ''} aria-invalid={!!e.bank_ifsc} />
        {#if e.bank_ifsc}<span class="field-error">{e.bank_ifsc}</span>{/if}
      </div>
      <div class="field">
        <label for="bh">Account holder name</label>
        <input id="bh" name="bank_account_holder" value={v.bank_account_holder ?? ''} />
      </div>
    </div>

    <h2>UPI</h2>
    <div class="field">
      <label for="up">UPI ID <span class="opt">(a payment QR is made from this automatically)</span></label>
      <input id="up" name="upi_id" placeholder="name@bank" value={v.upi_id ?? ''} aria-invalid={!!e.upi_id} />
      {#if e.upi_id}<span class="field-error">{e.upi_id}</span>{/if}
    </div>

    <h2>Terms</h2>
    <div class="field">
      <textarea name="terms" rows="3" aria-label="Terms and conditions">{v.terms ?? ''}</textarea>
      {#if e.terms}<span class="field-error">{e.terms}</span>{/if}
    </div>
    <button class="btn" type="submit">Save</button>
  </form>

  {#each [{ field: 'signature_url', title: 'Signature', hint: 'A PNG with a transparent background looks best. It is printed above “Authorised Signatory”.', url: s.signature_url }, { field: 'upi_qr_url', title: 'Own QR photo (optional)', hint: 'Only if you want to show your own QR image instead of the one made from your UPI ID.', url: s.upi_qr_url }] as img}
    <section class="card">
      <h2>{img.title}</h2>
      <p class="muted">{img.hint}</p>
      {#if img.url}<img class="prev" src={img.url} alt={img.title} />{/if}
      <form method="POST" action="?/image" enctype="multipart/form-data" use:enhance>
        <input type="hidden" name="field" value={img.field} />
        <input type="file" name="file" accept="image/png,image/jpeg,image/webp" />
        <button class="btn btn--sm" type="submit">Upload</button>
      </form>
      {#if img.url}
        <form method="POST" action="?/image" use:enhance>
          <input type="hidden" name="field" value={img.field} />
          <input type="hidden" name="remove" value="1" />
          <button class="btn btn--outline btn--sm" type="submit">Remove</button>
        </form>
      {/if}
    </section>
  {/each}
</div>

<style>
  .wrap { display: grid; gap: 16px; max-width: 760px; }
  .card { margin: 0; display: grid; gap: 12px; }
  .card form { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
  .card > form:first-of-type { display: block; }
  .opt { font-weight: 400; color: var(--text-muted, #756666); font-size: 0.85em; }
  .prev { max-width: 260px; max-height: 110px; object-fit: contain; background: #fff; border: 1px solid #e8dccf; border-radius: 8px; padding: 8px; }
</style>
