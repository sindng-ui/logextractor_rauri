import '@testing-library/jest-dom';

// Setup fake-indexeddb for testing IndexedDB-dependent code
import 'fake-indexeddb/auto';

// Node 25+/26 exposes an uninitialized localStorage getter without --localstorage-file,
// which can shadow jsdom's Storage in Vitest. Install a clean in-memory polyfill when needed.
if (
  typeof globalThis !== 'undefined' &&
  (typeof globalThis.localStorage === 'undefined' ||
    typeof globalThis.localStorage?.clear !== 'function')
) {
  const store = new Map<string, string>();
  const memoryStorage: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(String(key)) ? store.get(String(key))! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(String(key));
    },
    setItem(key: string, value: string) {
      store.set(String(key), String(value));
    },
  };

  Object.defineProperty(globalThis, 'localStorage', {
    value: memoryStorage,
    writable: true,
    configurable: true,
  });
  if (typeof window !== 'undefined') {
    Object.defineProperty(window, 'localStorage', {
      value: memoryStorage,
      writable: true,
      configurable: true,
    });
  }
}
