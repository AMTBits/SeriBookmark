import { t } from './i18n/index.js';
import { completeEmptyFields, migrateLegacySeries } from './series.js';

const databaseName = 'series-tracker';
const storeName = 'series';

export async function openLibrary(onDisconnect) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 2);
    let blocked = false;
    let migrationError;
    request.onupgradeneeded = ({ oldVersion }) => {
      if (!oldVersion) {
        const store = request.result.createObjectStore(storeName, { keyPath: 'id', autoIncrement: true });
        store.createIndex('normalizedTitle', 'normalizedTitle', { unique: true });
        return;
      }
      const transaction = request.transaction;
      const cursorRequest = transaction.objectStore(storeName).openCursor();
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result;
        if (!cursor) return;
        const record = cursor.value;
        let migrated;
        try {
          migrated = migrateLegacySeries(record);
        } catch (error) {
          // Opening the database reports only AbortError. Keep the underlying cause until rollback.
          migrationError = error;
          transaction.abort();
          return;
        }
        const update = cursor.update({ ...migrated, id: record.id, revision: record.revision });
        update.onerror = () => {
          // normalizedTitle is the only unique index. Let IndexedDB roll back the upgrade.
          if (update.error.name === 'ConstraintError') {
            migrationError = new Error(t('duplicateMigration'));
            migrationError.name = 'MigrationTitleConflict';
          }
        };
        cursor.continue();
      };
    };
    request.onerror = () => reject(migrationError ?? request.error);
    request.onblocked = () => {
      blocked = true;
      const error = new Error(t('openTab'));
      error.name = 'LibraryBlocked';
      reject(error);
    };
    request.onsuccess = () => {
      if (blocked) request.result.close();
      else resolve(request.result);
    };
  });
  let closed = false;
  function disconnect(reason) {
    if (closed) return;
    closed = true;
    onDisconnect(reason);
  }
  db.onversionchange = ({ newVersion }) => {
    db.close();
    // IndexedDB reports a null target version for a database deletion request.
    disconnect(newVersion === null ? 'deletion' : 'upgrade');
  };
  db.onclose = () => disconnect('unexpected');

  function read(query) {
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(storeName, 'readonly');
      const request = query(transaction.objectStore(storeName));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error || new Error(t('abortRead')));
    });
  }

  return {
    get closed() { return closed; },
    list: () => read((store) => store.getAll()),
    get: (id) => read((store) => store.get(id)),
    getByTitle: (normalizedTitle) => read((store) => store.index('normalizedTitle').get(normalizedTitle)),
    remove({ id, revision }) {
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(storeName, 'readwrite');
        const store = transaction.objectStore(storeName);
        const lookup = store.get(id);
        let removed = false;
        transaction.oncomplete = () => resolve(removed);
        transaction.onabort = () => reject(transaction.error || new Error(t('abortDelete')));

        lookup.onsuccess = () => {
          const current = lookup.result;
          if (!current || current.revision !== revision) return;
          store.delete(id);
          removed = true;
        };
      });
    },
    importRecords(records, completeFields) {
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(storeName, 'readwrite');
        const store = transaction.objectStore(storeName);
        const titles = store.index('normalizedTitle');
        const summary = { added: 0, completed: 0, skipped: 0 };
        transaction.oncomplete = () => resolve(summary);
        transaction.onabort = () => reject(transaction.error || new Error(t('abortImport')));

        for (const record of records) {
          const lookup = titles.get(record.normalizedTitle);
          lookup.onsuccess = () => {
            const current = lookup.result;
            if (!current) {
              store.add({ ...record, revision: 1 });
              summary.added++;
              return;
            }

            const completed = completeFields ? completeEmptyFields(current, record) : null;
            if (completed) {
              store.put({ ...completed, revision: current.revision + 1 });
              summary.completed++;
            } else {
              summary.skipped++;
            }
          };
        }
      });
    },
    replaceAll(records) {
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(storeName, 'readwrite');
        const store = transaction.objectStore(storeName);
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error || new Error(t('abortRestore')));

        try {
          store.clear();
          // New keys keep editors opened before a restore from updating restored records.
          for (const record of records) store.add({ ...record, revision: 1 });
        } catch (error) {
          transaction.abort();
          reject(error);
        }
      });
    },
    save(series, previous) {
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(storeName, 'readwrite');
        const store = transaction.objectStore(storeName);
        let writeRequest;
        let conflict;

        transaction.oncomplete = () => resolve(writeRequest.result);
        transaction.onabort = () => reject(conflict || transaction.error || new Error(t('abortWrite')));

        if (!previous) {
          writeRequest = store.add({ ...series, revision: 1 });
          return;
        }

        const lookup = store.get(previous.id);
        lookup.onsuccess = () => {
          if (lookup.result?.revision !== previous.revision) {
            conflict = new Error(t(lookup.result ? 'conflict' : 'missingEdit'));
            conflict.name = 'EditConflict';
            conflict.currentId = lookup.result?.id;
            transaction.abort();
            return;
          }
          writeRequest = store.put({
            ...series,
            id: previous.id,
            revision: previous.revision + 1,
          });
        };
      });
    },
  };
}
