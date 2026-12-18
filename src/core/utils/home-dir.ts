import os from "os";

/**
 * Home directory milik user yang menjalankan proses. Mengembalikan string kosong
 * bila tidak bisa ditentukan (mis. container tanpa HOME dan tanpa entri passwd
 * untuk uid-nya), bukan melempar error. Jangan pernah menggantinya dengan path
 * home milik mesin tertentu.
 */
export function getHomeDir(): string {
  try {
    return os.homedir();
  } catch {
    return "";
  }
}
