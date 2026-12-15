/** Shared backup status, so the Settings panel and the automatic weekly run show the same progress. */
import { askBackupFolder, backupDue, lastBackup, runBackup, silentBackupFolder, type BackupResult } from './backup';
import { folderSupported, savedFolder } from './saveFolder';

class BackupState {
  busy = $state(false);
  progress = $state('');
  result = $state<BackupResult | null>(null);
  error = $state('');
  folderName = $state('');
  last = $state<Date | null>(null);
  /** Weekly backup is due but Chrome needs a click to allow the folder again. */
  needsAllow = $state(false);

  async refresh() {
    this.last = lastBackup();
    this.folderName = (await savedFolder('backup-folder'))?.name ?? '';
  }

  /** From a click: asks for the folder / permission if needed, then backs up. */
  async now() {
    if (this.busy) return;
    const dir = await askBackupFolder();
    if (!dir) return;
    await this.go(dir);
  }

  /** Opening the admin panel: back up quietly when a week has passed and the folder is allowed. */
  async auto() {
    if (!folderSupported() || this.busy) return;
    try {
      if (sessionStorage.getItem('mehfeez-backup-tried')) return;
      sessionStorage.setItem('mehfeez-backup-tried', '1');
    } catch {
      /* ignore */
    }
    await this.refresh();
    if (!this.folderName || !backupDue()) return;
    const dir = await silentBackupFolder();
    if (dir) await this.go(dir);
    else this.needsAllow = true;
  }

  private async go(dir: Awaited<ReturnType<typeof askBackupFolder>>) {
    if (!dir) return;
    this.busy = true;
    this.needsAllow = false;
    this.error = '';
    this.result = null;
    try {
      this.result = await runBackup(dir, (m) => (this.progress = m));
    } catch (e) {
      this.error = e instanceof Error ? e.message : 'Backup failed.';
    } finally {
      this.busy = false;
      this.progress = '';
      await this.refresh();
    }
  }
}

export const backup = new BackupState();
