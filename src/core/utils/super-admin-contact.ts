import { env } from "../../config/env.js";

/**
 * Label kontak Super Admin untuk pesan bot, mis. " (@username)". Kosong bila
 * SUPER_ADMIN_CONTACT tidak diisi: handle Telegram pemilik tidak tertulis di kode.
 * Hanya bentuk username Telegram yang diterima, jadi nilai env tidak bisa
 * menyuntik HTML ke pesan.
 */
export function superAdminContactLabel(value: string = env.SUPER_ADMIN_CONTACT): string {
  const handle = value.trim().replace(/^@/, "");
  return /^[A-Za-z0-9_]{5,32}$/.test(handle) ? ` (@${handle})` : "";
}
