import os from "os";
import path from "path";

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

/**
 * Folder bin milik user (bukan sistem) tempat sebuah executable biasa dipasang.
 * Kosong bila home directory tidak diketahui: tanpa home, path.join("", ...)
 * menghasilkan path RELATIF terhadap working directory, dan file bernama sama
 * di sana bisa ikut terpilih lalu dijalankan.
 */
export function homeBinaryCandidates(homeDir: string, binary: string): string[] {
  if (homeDir === "") return [];
  return [
    path.join(homeDir, ".local", "bin", binary),
    path.join(homeDir, ".gemini", "antigravity", "bin", binary),
    path.join(homeDir, ".cargo", "bin", binary),
    path.join(homeDir, ".npm-global", "bin", binary),
  ];
}
