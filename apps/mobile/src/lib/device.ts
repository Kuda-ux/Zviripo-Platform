import { Platform } from 'react-native';
import * as SQLite from 'expo-sqlite';

const STORAGE_KEY = 'zviripo.device_id';
const NATIVE_DB = 'zviripo-device.db';

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

function readWeb(): string | null {
  try {
    return globalThis.localStorage?.getItem(STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
}

function writeWeb(id: string): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, id);
  } catch {
    // Storage may be unavailable (private mode); the session id still works.
  }
}

function readNative(): string | null {
  try {
    const db = SQLite.openDatabaseSync(NATIVE_DB);
    db.execSync(
      'CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)',
    );
    const row = db.getFirstSync<{ value: string }>(
      'SELECT value FROM kv WHERE key = ?',
      STORAGE_KEY,
    );
    return row?.value ?? null;
  } catch {
    return null;
  }
}

function writeNative(id: string): void {
  try {
    const db = SQLite.openDatabaseSync(NATIVE_DB);
    db.execSync(
      'CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)',
    );
    db.runSync('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)', [STORAGE_KEY, id]);
  } catch {
    // Fall through — an ephemeral id is better than a crash.
  }
}

let cachedId: string | null = null;

/**
 * Stable per-install device identifier. Persisted in localStorage on web/PWA
 * and in a small SQLite KV store on native, so sync operations and the devices
 * registry stay correlated across restarts instead of minting a new id each launch.
 */
export function getDeviceId(): string {
  if (cachedId) return cachedId;
  if (Platform.OS === 'web') {
    cachedId = readWeb() ?? createId();
    writeWeb(cachedId);
    return cachedId;
  }
  cachedId = readNative() ?? createId();
  writeNative(cachedId);
  return cachedId;
}
