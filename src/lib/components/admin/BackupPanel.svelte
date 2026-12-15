<script lang="ts">
  import { onMount } from 'svelte';
  import { backup } from '$lib/backup.svelte';
  import { BACKUP_EVERY_DAYS } from '$lib/backup';
  import { chooseFolder, folderSupported } from '$lib/saveFolder';

  let supported = $state(true);
  onMount(() => {
    supported = folderSupported();
    backup.refresh();
  });
  const when = (d: Date) => d.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  async function change() {
    if (await chooseFolder('backup-folder')) await backup.refresh();
  }
</script>

<section class="card backup" id="backup">
  <h2>Backup</h2>
  {#if !supported}
    <p class="muted">Backups are saved into a folder on your computer. Open the admin panel in <strong>Chrome or Edge on your computer</strong> to use this.</p>
  {:else}
    <p class="muted small">
      Saves all products, prices, cost prices, stock, categories, customers, enquiries, GST bills and photos into a folder on this computer —
      Excel files you can open, plus a full copy for restoring. It runs by itself every {BACKUP_EVERY_DAYS} days when you open the admin panel here.
    </p>
    <dl>
      <dt>Folder</dt>
      <dd>{backup.folderName || 'Not chosen yet'}</dd>
      <dt>Last backup</dt>
      <dd>{backup.last ? when(backup.last) : 'Never'}</dd>
    </dl>
    {#if backup.busy}<p class="busy">{backup.progress || 'Working…'}</p>{/if}
    {#if backup.error}<div class="alert alert--error">{backup.error}</div>{/if}
    {#if backup.result}
      <div class="alert alert--success">
        Backup saved in <strong>{backup.result.folder}</strong> — {backup.result.files} files, {backup.result.photos} photo{backup.result.photos === 1 ? '' : 's'}.
        {#if backup.result.failedPhotos}{backup.result.failedPhotos} photo(s) could not be copied.{/if}
      </div>
    {/if}
    <div class="row">
      <button class="btn btn--sm" type="button" disabled={backup.busy} onclick={() => backup.now()}>
        {backup.folderName ? 'Back up now' : 'Choose folder & back up'}
      </button>
      {#if backup.folderName}<button class="btn btn--sm btn--outline" type="button" disabled={backup.busy} onclick={change}>Change folder</button>{/if}
    </div>
    <p class="muted small warn">The backup contains cost prices, bank details and customer data — keep the folder private.</p>
  {/if}
</section>

<style>
  .small { font-size: 0.88rem; }
  dl { display: grid; grid-template-columns: auto 1fr; gap: 4px 14px; margin: 12px 0; font-size: 0.92rem; }
  dt { color: var(--muted, #756666); }
  dd { margin: 0; font-weight: 600; }
  .row { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 8px; }
  .busy { font-weight: 600; color: var(--burgundy); }
  .warn { margin-top: 10px; }
</style>
