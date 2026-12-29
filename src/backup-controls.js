import { t } from './i18n/index.js';
import { rememberLibraryUse } from './library-usage.js';
import { BackupEncodingError, downloadBackup, readBackupFile } from './series-backup.js';

export function setupBackupControls({ narrowLibrary, seriesCount, announce, reportWriteError, beginAction, refreshLibrary }) {
  const byId = (id) => document.getElementById(id);
  const menu = byId('backup-menu');
  const toggle = byId('backup-toggle');
  const welcomeImport = byId('welcome-import');
  const buttons = menu.querySelectorAll('button');
  const completeFields = byId('complete-fields');

  function position() {
    const focused = document.activeElement;
    byId(narrowLibrary.matches ? 'mobile-tools' : 'desktop-backups').append(menu);
    menu.open = !narrowLibrary.matches;
    if (menu.contains(focused)) return menu.open ? focused : toggle;
  }

  function closeMobileMenu() {
    if (narrowLibrary.matches) menu.open = false;
  }

  menu.addEventListener('focusout', (event) => {
    // Opening the file picker can move focus away from the document.
    if (event.relatedTarget && !menu.contains(event.relatedTarget)) closeMobileMenu();
  });
  menu.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && menu.open) {
      menu.open = false;
      toggle.focus();
    }
  });
  document.addEventListener('click', (event) => {
    if (!menu.contains(event.target)) closeMobileMenu();
  });

  function focusToggle() {
    closeMobileMenu();
    if (byId('empty-library').hidden) toggle.focus();
    else welcomeImport.focus();
  }

  function disable() {
    welcomeImport.disabled = true;
    for (const button of buttons) button.disabled = true;
  }

  async function runAction(operation, file) {
    const { repository, isCurrent } = beginAction();
    if (repository.closed) return;
    focusToggle();
    welcomeImport.setAttribute('aria-disabled', 'true');
    for (const button of buttons) button.disabled = true;
    try {
      if (operation === 'export') {
        downloadBackup(await repository.list());
        if (isCurrent()) announce(t('download'), { reveal: true });
      } else {
        await processFile(operation, file, repository, isCurrent);
      }
    } catch (error) {
      console.error(error);
      if (isCurrent()) announce(t(operation + 'Error'), { reveal: true });
      else if (operation === 'import') reportWriteError('failedImport');
      else if (operation === 'restore') reportWriteError('failedRestore');
    } finally {
      welcomeImport.removeAttribute('aria-disabled');
      for (const button of buttons) button.disabled = repository.closed;
    }
  }

  function updatePrompt(prompt, count) {
    prompt.dataset.backupCount = String(count);
    const key = prompt.id === 'import-description' ? 'importPrompt' : 'restorePrompt';
    prompt.textContent = t(key, seriesCount(count));
  }

  function refreshLanguage() {
    for (const prompt of document.querySelectorAll('dialog[open] [data-backup-count]')) {
      updatePrompt(prompt, Number(prompt.dataset.backupCount));
    }
  }

  function confirmBackup(operation, count) {
    const dialog = byId(operation + '-dialog');
    updatePrompt(byId(operation + '-description'), count);
    if (operation === 'import') completeFields.checked = false;
    dialog.returnValue = '';
    dialog.showModal();
    return new Promise((resolve) => {
      dialog.addEventListener('close', () => resolve(dialog.returnValue === operation), { once: true });
    });
  }

  async function processFile(operation, file, repository, isCurrent) {
    let records;
    try {
      records = await readBackupFile(file);
    } catch (error) {
      if (isCurrent()) {
        announce(error instanceof BackupEncodingError ? error.message : t('backupError', error.message), { reveal: true });
      }
      return;
    }
    if (!isCurrent()) return;

    const confirmed = await confirmBackup(operation, records.length);
    if (!isCurrent()) return;
    if (!confirmed) {
      announce(t(operation + 'Canceled'));
      return;
    }

    if (operation === 'import') {
      const { added, completed, skipped } = await repository.importRecords(records, completeFields.checked);
      if (records.length) rememberLibraryUse();
      if (isCurrent()) await refreshLibrary(t('imported', added, completed, skipped));
    } else {
      await repository.replaceAll(records);
      if (records.length) rememberLibraryUse();
      if (isCurrent()) await refreshLibrary(t('restored', seriesCount(records.length)));
    }
  }

  byId('export-backup').addEventListener('click', () => void runAction('export'));
  welcomeImport.addEventListener('click', () => byId('import-backup').click());
  for (const operation of ['import', 'restore']) {
    const button = byId(operation + '-backup');
    const input = byId(operation + '-file');
    button.addEventListener('click', () => {
      focusToggle();
      input.click();
    });
    input.addEventListener('change', () => {
      const file = input.files[0];
      input.value = '';
      if (file && !button.disabled) void runAction(operation, file);
    });
  }

  return { position, closeMobileMenu, refreshLanguage, disable };
}
