/**
 * Export local, sans écriture ni réinitialisation.
 * IMPORTANT : ne sauvegarde PAS les tables distantes ni les fichiers Supabase Storage.
 */
const PRIVATE_KEY = /supabase|auth|token|secret|password|session|apikey|api.key|credential|jwt/i;

function safeFileName() {
  return "doula-agro-sauvegarde-locale-" + new Date().toISOString().replace(/[:.]/g, "-") + ".json";
}

async function exportDatabase(name: string): Promise<{ name: string; stores: Record<string, unknown[]> }> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const stores: Record<string, unknown[]> = {};
      const names = Array.from(db.objectStoreNames).filter(storeName => !PRIVATE_KEY.test(storeName));
      if (!names.length) { db.close(); resolve({ name, stores }); return; }
      const transaction = db.transaction(names, "readonly");
      transaction.onerror = () => { db.close(); reject(transaction.error); };
      transaction.oncomplete = () => { db.close(); resolve({ name, stores }); };
      names.forEach(storeName => {
        const get = transaction.objectStore(storeName).getAll();
        get.onsuccess = () => { stores[storeName] = get.result; };
      });
    };
  });
}

export async function downloadLocalBackup(): Promise<{ databases: number; keys: number }> {
  const local: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && !PRIVATE_KEY.test(key)) local[key] = localStorage.getItem(key) ?? "";
  }
  const databases: Array<{ name: string; stores: Record<string, unknown[]> }> = [];
  if (typeof indexedDB.databases === "function") {
    const infos = await indexedDB.databases();
    for (const info of infos) {
      if (info.name && !PRIVATE_KEY.test(info.name)) {
        databases.push(await exportDatabase(info.name));
      }
    }
  }
  const payload = {
    format: "doula-agro-local-backup-v1",
    createdAt: new Date().toISOString(),
    scope: "localStorage et IndexedDB accessibles sur cet appareil et cette origine",
    exclusions: ["sessions et clés d'authentification", "tables Supabase distantes", "photos Supabase Storage"],
    localStorage: local,
    indexedDB: databases,
  };
  const data = JSON.stringify(payload, (_key, value) => {
    if (value instanceof Blob) return { __type: "Blob", size: value.size, mime: value.type, note: "Contenu binaire non inclus" };
    return value;
  }, 2);
  const url = URL.createObjectURL(new Blob([data], { type: "application/json" }));
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = safeFileName();
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  return { databases: databases.length, keys: Object.keys(local).length };
}
