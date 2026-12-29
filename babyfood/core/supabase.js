import { ref } from './vue.js';

let db = null;
let pendingSyncCount = 0;

export const syncStatus = ref('offline');

export const getDb = () => db;

export const initSupabase = () => {
  const cfg = window.__BABYFOOD_CONFIG__ || {};
  const url = cfg.supabaseUrl || '';
  const key = cfg.supabaseKey || '';
  if (!url || !url.startsWith('https://') || !window.supabase) {
    console.warn('Supabase not configured');
    syncStatus.value = 'offline';
    return false;
  }
  db = window.supabase.createClient(url, key);
  syncStatus.value = 'online';
  return true;
};

export const withSync = async (fn) => {
  pendingSyncCount++;
  syncStatus.value = 'syncing';
  try {
    return await fn();
  } finally {
    pendingSyncCount = Math.max(0, pendingSyncCount - 1);
    syncStatus.value = pendingSyncCount > 0 ? 'syncing' : (db ? 'online' : 'offline');
  }
};

export const extractFunctionError = async (data, error, fallbackMsg) => {
  if (data?.error) return data.error;
  if (error?.context && typeof error.context.json === 'function') {
    try {
      const body = await error.context.json();
      if (body?.error) return body.error;
      if (body?.message) return body.message;
    } catch {}
  }
  return error?.message || fallbackMsg;
};
