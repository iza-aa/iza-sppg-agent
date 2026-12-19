import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TEST_DUMMY_ENV } from "./setup-env.js";

// Tes ini menjaga `npm test` biasa tetap aman: tidak pernah memakai kredensial dari .env
// dan tidak pernah menyentuh database nyata. Setiap pemeriksaan menjalankan vitest lagi
// sebagai proses baru, jadi yang diuji adalah perilaku `npm test` yang sesungguhnya
// (termasuk .env di folder ini), bukan environment yang sudah terlanjur terbaca di
// proses ini.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const THIS_FILE = path.relative(ROOT, fileURLToPath(import.meta.url));

// File tes yang benar-benar memakai klien Supabase asli (bukan mock).
const LIVE_DB_FILES = ["tests/repositories.test.ts", "tests/draft-auto-expiry.test.ts"];

// Tes di salah satu file di atas yang tidak menyentuh database sama sekali. Dipakai untuk
// memeriksa bahwa RUN_DB_TESTS=1 benar-benar membuka gerbang, tanpa perlu database sungguhan.
const DB_FREE_TEST = "should cancel auto-expiry timer when requested";

const CREDENTIALS_TEST = "loads dummy credentials unless a variable is exported explicitly";
// Penanda bahwa proses ini adalah anak dari tes CREDENTIALS_TEST, supaya tes itu tidak
// menjalankan vitest lagi secara tak berujung.
const PROBE = "MBG_TEST_ISOLATION_PROBE";
// Satu kredensial yang di-export eksplisit di tes itu: harus menang atas dummy.
const EXPORTED: Record<string, string> = { GEMINI_API_KEYS: "explicitly-exported-gemini-key" };

// Status yang dipakai reporter JSON vitest untuk tes yang dilewati.
const SKIPPED = "skipped";

type JsonTest = { title: string; status: string; failureMessages?: string[] };
type JsonReport = {
  success: boolean;
  numFailedTests: number;
  numPendingTests: number;
  testResults: { name: string; assertionResults: JsonTest[] }[];
};

/**
 * Menjalankan vitest lagi sebagai proses baru. Nilai `undefined` pada `env` berarti
 * variabel itu dihapus dari environment anak. Pool `threads` hanya untuk mempercepat
 * proses anak; gerbang RUN_DB_TESTS dan setupFiles tidak bergantung pada pool.
 */
function runVitest(args: string[], env: Record<string, string | undefined>): JsonReport {
  const childEnv: Record<string, string> = {};
  for (const [name, value] of Object.entries({ ...process.env, ...env })) {
    if (value !== undefined) childEnv[name] = value;
  }
  const run = spawnSync("npx", ["vitest", "run", "--pool=threads", ...args, "--reporter=json"], {
    cwd: ROOT,
    env: childEnv,
    encoding: "utf8",
    timeout: 50_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (run.error) throw run.error;

  // Tulisan lain dari tes bisa mendahului laporan di stdout, jadi cari awal objeknya.
  const start = run.stdout.indexOf('{"numTotalTestSuites"');
  if (start < 0) {
    throw new Error(
      `Laporan JSON vitest tidak ditemukan.\nstdout:\n${run.stdout.slice(-2000)}\nstderr:\n${run.stderr.slice(-2000)}`
    );
  }
  return JSON.parse(run.stdout.slice(start, run.stdout.lastIndexOf("}") + 1));
}

function testOf(report: JsonReport, file: string, title: string): JsonTest {
  const result = report.testResults.find((entry) => entry.name.endsWith(file));
  expect(result, `${file}: file tes tidak ada di laporan`).toBeDefined();
  const test = result!.assertionResults.find((entry) => entry.title === title);
  expect(test, `${file}: tes "${title}" tidak ada di laporan`).toBeDefined();
  return test!;
}

function expectPassed(report: JsonReport, file: string, title: string) {
  const test = testOf(report, file, title);
  expect(test.status, `${file}: ${title}\n${(test.failureMessages ?? []).join("\n")}`).toBe("passed");
  expect(report.numFailedTests).toBe(0);
}

// Semua kredensial dihapus dari environment, seolah-olah tidak ada yang di-export.
function withoutCredentials(): Record<string, string | undefined> {
  return Object.fromEntries(Object.keys(TEST_DUMMY_ENV).map((name) => [name, undefined]));
}

describe("DB test isolation", () => {
  it.skipIf(process.platform === "win32")(
    CREDENTIALS_TEST,
    async () => {
      if (process.env[PROBE] !== "1") {
        // Induk: jalankan tes ini lagi sebagai proses baru tanpa kredensial apa pun di
        // environment, kecuali satu yang sengaja di-export.
        const report = runVitest([THIS_FILE, "-t", CREDENTIALS_TEST], {
          ...withoutCredentials(),
          ...EXPORTED,
          [PROBE]: "1",
        });
        expectPassed(report, THIS_FILE, CREDENTIALS_TEST);
        return;
      }

      // Anak: semua kredensial memakai nilai dummy dari tests/setup-env.ts, bukan dari
      // .env, kecuali yang di-export eksplisit. Nilai dibandingkan sebagai teks karena
      // PRIMARY_SUPER_ADMIN_ID diubah menjadi angka oleh skema env.
      const { env } = await import("../src/config/env.js");
      for (const [name, dummy] of Object.entries(TEST_DUMMY_ENV)) {
        expect(String(env[name as keyof typeof env]), name).toBe(EXPORTED[name] ?? dummy);
      }
      expect(env.SUPABASE_URL).toBe("http://127.0.0.1:9");
      expect(env.SUPABASE_SERVICE_ROLE_KEY).toBe("test-service-role-key");
      expect(env.PRIMARY_SUPER_ADMIN_ID).toBe(100000001);
      // Alamat database wajib loopback supaya koneksi yang tidak sengaja tidak bisa
      // meninggalkan mesin ini.
      expect(env.SUPABASE_URL).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    },
    120_000
  );

  it.skipIf(process.platform === "win32")(
    "skips the live-database tests unless RUN_DB_TESTS=1 is set",
    () => {
      const skipped = runVitest(LIVE_DB_FILES, { RUN_DB_TESTS: undefined });
      let skippedCount = 0;
      for (const file of LIVE_DB_FILES) {
        const result = skipped.testResults.find((entry) => entry.name.endsWith(file));
        expect(result, `${file}: file tes tidak ada di laporan`).toBeDefined();
        expect(result!.assertionResults.length, `${file}: tidak ada tes yang terkumpul`).toBeGreaterThan(0);
        for (const test of result!.assertionResults) {
          expect(test.status, `${file}: ${test.title}`).toBe(SKIPPED);
        }
        skippedCount += result!.assertionResults.length;
      }
      expect(skipped.numPendingTests).toBe(skippedCount);
      expect(skipped.numFailedTests).toBe(0);
      expect(skipped.success).toBe(true);

      // Dengan persetujuan eksplisit gerbangnya terbuka: tes itu dijalankan, bukan dilewati.
      const optedIn = runVitest(["tests/draft-auto-expiry.test.ts", "-t", DB_FREE_TEST], {
        RUN_DB_TESTS: "1",
      });
      expectPassed(optedIn, "tests/draft-auto-expiry.test.ts", DB_FREE_TEST);
    },
    120_000
  );
});
