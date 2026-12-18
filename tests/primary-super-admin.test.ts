import { describe, it, expect, vi, afterEach } from "vitest";
import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";
import { fileURLToPath } from "url";

// ID Telegram pemilik adalah data pribadi: satu-satunya sumber yang sah adalah
// environment (PRIMARY_SUPER_ADMIN_ID), tidak boleh tertulis di kode.
const OWNER_ID_ENV = "PRIMARY_SUPER_ADMIN_ID";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// src/config/env.ts membaca file .env setiap kali modulnya di-import. Di mesin yang
// punya .env berisi nilai asli, tes "menolak start" dilewati oleh nilai dari file itu.
// Di file ini pembacaan .env dimatikan: environment hanya berasal dari tes ini.
vi.mock("dotenv", () => ({ default: { config: () => ({}) } }));

// Variabel wajib selain ID pemilik: nilai dummy, berlaku hanya untuk file ini.
const REQUIRED_DUMMIES = {
  TELEGRAM_BOT_TOKEN_PATILA: "dummy-bot-token",
  GOOGLE_DRIVE_FOLDER_ID: "dummy-folder-id",
  GOOGLE_SHEET_ID_MASTER: "dummy-sheet-master",
  GOOGLE_SHEET_ID_PATILA: "dummy-sheet-patila",
  GEMINI_API_KEYS: "dummy-key-1",
  SUPABASE_URL: "http://127.0.0.1:54321",
  SUPABASE_SERVICE_ROLE_KEY: "dummy-service-role-key",
};
for (const [name, value] of Object.entries(REQUIRED_DUMMIES)) process.env[name] ??= value;

const ORIGINAL_OWNER_ID = process.env[OWNER_ID_ENV];

function* walk(dir: string): Generator<string> {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else yield full;
  }
}

const GUARDED_DIRS = ["src", "scripts", "supabase"];

/**
 * File yang dilacak git di folder yang dijaga, karena itulah yang ikut ke repository.
 * Tanpa git (mis. source tarball) kembali ke membaca isi folder.
 */
function guardedFiles(): string[] {
  try {
    const listed = execFileSync("git", ["ls-files", "--", ...GUARDED_DIRS], {
      cwd: ROOT,
      encoding: "utf8",
    });
    return listed
      .split("\n")
      .filter(Boolean)
      .map((file) => path.join(ROOT, file));
  } catch {
    return GUARDED_DIRS.flatMap((dir) => [...walk(path.join(ROOT, dir))]);
  }
}

async function loadWithEnv(value: string | undefined) {
  vi.resetModules();
  if (value === undefined) delete process.env[OWNER_ID_ENV];
  else process.env[OWNER_ID_ENV] = value;
  return import("../src/config/env.js");
}

describe("Primary Super Admin", () => {
  afterEach(() => {
    // Kembalikan environment seperti sebelum tes berjalan agar file lain tidak terpengaruh.
    if (ORIGINAL_OWNER_ID === undefined) delete process.env[OWNER_ID_ENV];
    else process.env[OWNER_ID_ENV] = ORIGINAL_OWNER_ID;
    vi.resetModules();
    vi.restoreAllMocks();
  });

  it("takes the owner id from PRIMARY_SUPER_ADMIN_ID", async () => {
    await loadWithEnv("4242424242");
    const { env } = await import("../src/config/env.js");
    const { UserRepository, PRIMARY_SUPER_ADMIN_ID } = await import(
      "../src/core/db/repositories/user.repository.js"
    );
    expect(env.PRIMARY_SUPER_ADMIN_ID).toBe(4242424242);
    expect(PRIMARY_SUPER_ADMIN_ID).toBe(4242424242);

    const repo = new UserRepository({ from: vi.fn() } as any);
    const ownerId = 4242424242;
    expect(await repo.isAllowed(ownerId)).toBe(true);
    expect(await repo.isSuperAdmin(ownerId)).toBe(true);

    // Pemilik tidak bisa dicabut atau diturunkan, bahkan oleh dirinya sendiri.
    const revoked = await repo.revokeUserAccess(ownerId, ownerId);
    expect(revoked.success).toBe(false);
    const changed = await repo.changeUserRole(ownerId, "member", ownerId);
    expect(changed.success).toBe(false);

    // Baris pemilik belum ada di database pun, pemilik tetap dikenali sebagai Super Admin.
    const owner = await repo.getUser(ownerId);
    expect(owner?.id).toBe(ownerId);
    expect(owner?.role).toBe("super_admin");
  });

  it("gives the owner fallback row no username and no personal name", async () => {
    await loadWithEnv("4242424242");
    const { UserRepository } = await import("../src/core/db/repositories/user.repository.js");
    const repo = new UserRepository({ from: vi.fn() } as any);
    const owner = await repo.getUser(4242424242);
    expect(owner?.username).toBeUndefined();
    expect(owner?.first_name).toBe("Super Admin");
  });

  it("does not treat an id other than the configured one as the owner", async () => {
    await loadWithEnv("4242424242");
    const { UserRepository } = await import("../src/core/db/repositories/user.repository.js");
    const repo = new UserRepository({ from: vi.fn() } as any);
    expect(await repo.isAllowed(100000001)).toBe(false);
    expect(await repo.isSuperAdmin(100000001)).toBe(false);
  });

  it("refuses to start when PRIMARY_SUPER_ADMIN_ID is missing, even with a .env file present", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(loadWithEnv(undefined)).rejects.toThrow("Invalid application environment configuration");
  });

  it.each(["", "abc", "0", "-5", "12.5"])("refuses to start for the value %j", async (value) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(loadWithEnv(value)).rejects.toThrow("Invalid application environment configuration");
  });

  it("keeps account ids out of the source, the scripts and the migrations", () => {
    const hits: string[] = [];
    for (const file of guardedFiles()) {
      if (!/\.(ts|js|sh|sql)$/.test(file)) continue;
      const text = fs.readFileSync(file, "utf8");
      if (/(?<![\d.])\d{9,13}(?![\d.])/.test(text)) hits.push(path.relative(ROOT, file));
    }
    expect(hits).toEqual([]);
  });
});
