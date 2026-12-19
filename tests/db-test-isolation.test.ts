import { describe, it, expect, afterAll } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RUN_DB_TESTS, TEST_DUMMY_ENV } from "./setup-env.js";

// Tes ini menjaga `npm test` biasa tetap aman: tidak pernah memakai kredensial dari .env
// dan tidak pernah menyentuh database nyata. Setiap pemeriksaan menjalankan vitest lagi
// sebagai proses baru, jadi yang diuji adalah perilaku `npm test` yang sesungguhnya
// (termasuk .env di folder ini), bukan environment yang sudah terlanjur terbaca di
// proses ini.
//
// Batas yang perlu diketahui: pemeriksaan kredensial baru bermakna penuh di checkout yang
// punya file .env (mesin developer). Di checkout tanpa .env ia hanya membuktikan nilai
// dummy terpasang. Pemanggilan klien Supabase di luar gerbang tetap digagalkan oleh
// penjaga di tests/setup-env.ts, di mesin mana pun; tes penjaga di bawah membuktikan itu
// di semua sistem operasi kecuali Windows, tempat tes itu dilewati.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const THIS_FILE = path.relative(ROOT, fileURLToPath(import.meta.url));

// File tes yang memakai klien Supabase asli (bukan mock) saat RUN_DB_TESTS=1. Tanpa itu
// seluruh suitenya dilewati dan klien tidak dibuat sama sekali.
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

// Tes yang memanggil klien Supabase sekali tanpa persetujuan, dan penanda bahwa proses
// ini adalah anak dari tes penjaga. Tes itu hanya dijalankan di dalam anak itu.
const GUARD_PROBE_TEST = "guard probe: uses the Supabase client without opting in";
const GUARD_PROBE = "MBG_GUARD_PROBE";

// Status yang dipakai reporter JSON vitest untuk tes yang dilewati.
const SKIPPED = "skipped";

type JsonTest = { title: string; status: string; failureMessages?: string[] };
type JsonSuite = { name: string; status: string; message?: string; assertionResults: JsonTest[] };
type JsonReport = {
  success: boolean;
  numFailedTests: number;
  numFailedTestSuites: number;
  numPendingTests: number;
  testResults: JsonSuite[];
};

// Waktu maksimum satu proses anak, lalu waktu tunggu tes yang menjalankan dua anak
// berturut-turut (ditunggu dengan santai).
const CHILD_TIMEOUT_MS = 50_000;
const CHILD_TIMEOUT = CHILD_TIMEOUT_MS * 2 + 30_000;

// Vitest dijalankan lewat node dan berkas masukannya sendiri, bukan npx: perintahnya
// sama di semua mesin dan tidak bergantung pada apa pun yang terpasang di luar repo.
const VITEST_ENTRY = path.join(ROOT, "node_modules", "vitest", "vitest.mjs");

// Folder sementara untuk laporan JSON anak, dibuat saat pertama kali dipakai. Reporter JSON
// vitest 5 tidak mencetak ke stdout lagi, melainkan menulis berkas; tempatnya dipilih sendiri
// lewat --outputFile.json, jadi laporan itu tidak pernah tertinggal di checkout dan tidak
// bisa tertukar dengan laporan anak lain.
let reportDir: string | undefined;

const tail = (text: string) => text.slice(-2000);

/** Berkas laporan untuk proses anak berikutnya; laporan anak sebelumnya sudah dibuang. */
function nextReportFile(): string {
  reportDir ??= fs.mkdtempSync(path.join(os.tmpdir(), "mbg-vitest-report-"));
  const file = path.join(reportDir, "report.json");
  fs.rmSync(file, { force: true });
  return file;
}

/**
 * Menjalankan vitest lagi sebagai proses baru dan mengembalikan keluarannya apa adanya.
 * Nilai `undefined` pada `env` berarti variabel itu dihapus dari environment anak.
 */
function spawnVitest(args: string[], env: Record<string, string | undefined>) {
  const childEnv: Record<string, string> = {};
  for (const [name, value] of Object.entries({ ...process.env, ...env })) {
    if (value !== undefined) childEnv[name] = value;
  }
  const run = spawnSync(
    process.execPath,
    [VITEST_ENTRY, "run", ...args, "--reporter=json", `--outputFile.json=${nextReportFile()}`],
    {
      cwd: ROOT,
      env: childEnv,
      encoding: "utf8",
      timeout: CHILD_TIMEOUT_MS,
      maxBuffer: 16 * 1024 * 1024,
    }
  );
  if (run.error) throw run.error;
  return run;
}

/**
 * Laporan JSON yang ditulis anak, atau null kalau anak tidak meninggalkan laporan yang bisa
 * dibaca.
 */
function reportOf(): JsonReport | null {
  if (!reportDir) return null;
  const file = path.join(reportDir, "report.json");
  if (!fs.existsSync(file)) return null;
  try {
    const report = JSON.parse(fs.readFileSync(file, "utf8"));
    return Array.isArray(report?.testResults) ? (report as JsonReport) : null;
  } catch {
    // Terpotong atau bukan JSON: dilaporkan sebagai tidak ada, dan pemanggil mencetak
    // ekor keluaran anak.
    return null;
  }
}

/**
 * Perintah untuk mengulang anak dengan reporter biasa, dalam bentuk yang bisa disalin ke
 * terminal dari root repo. Reporter JSON sengaja tidak ikut: laporan JSON hanya membawa
 * galat pertama sebuah berkas, tanpa jejaknya, sedangkan reporter biasa mencetak semuanya.
 */
function commandLineOf(args: string[]): string {
  return ["node", path.relative(ROOT, VITEST_ENTRY), "run", ...args].join(" ");
}

/**
 * Kegagalan yang dilaporkan anak, tiap tes lalu tiap suite. Laporan JSON tetap ditulis
 * saat ada tes yang gagal, jadi sebab kegagalan dibaca dari sana dan bukan dari ekor
 * stdout, yang tidak memuatnya. Kalau anak gagal tanpa satu pun kegagalan
 * terbaca, perintah untuk mengulanginya dengan reporter biasa ikut ditulis.
 */
function failuresOf(report: JsonReport | null, args: string[]): string {
  const rerun = `ulangi dengan reporter biasa dari ${ROOT}: ${commandLineOf(args)}`;
  if (!report) return `(anak tidak menulis laporan JSON yang bisa dibaca; ${rerun})`;

  const lines: string[] = [];
  for (const suite of report.testResults) {
    const failedTests = suite.assertionResults.filter((test) => test.status === "failed");
    for (const test of failedTests) {
      lines.push(`${suite.name}: ${test.title}\n${(test.failureMessages ?? []).join("\n")}`);
    }
    // Suite bisa gagal di luar tesnya (pengumpulan modul, afterAll), dan itu tidak masuk
    // assertionResults. Pesannya selalu ditulis saat suite gagal: kegagalan afterAll bisa
    // terjadi bersamaan dengan kegagalan sebuah tes di berkas yang sama.
    if (suite.status === "failed") {
      const outside = failedTests.length > 0 ? "suite juga gagal di luar tesnya" : "suite gagal di luar tesnya";
      lines.push(`${suite.name}: ${outside}\n${suite.message || "(tanpa pesan)"}`);
    }
  }
  return lines.length > 0
    ? lines.join("\n\n")
    : `(anak gagal tanpa melaporkan tes atau suite yang gagal: galatnya di luar tes, atau tidak ada file tes yang cocok; ${rerun})`;
}

/**
 * Menjalankan vitest lagi sebagai proses baru. Anak harus keluar dengan status 0; kalau
 * tidak, keluarannya dilempar bersama kegagalan yang dilaporkan anak.
 */
function runVitest(args: string[], env: Record<string, string | undefined>): JsonReport {
  const run = spawnVitest(args, env);
  const report = reportOf();

  if (run.status !== 0) {
    const how = run.status === null ? `sinyal ${run.signal}` : `status ${run.status}`;
    throw new Error(
      `vitest anak berhenti dengan ${how}.\nkegagalan:\n${failuresOf(report, args)}\nstdout:\n${tail(run.stdout)}\nstderr:\n${tail(run.stderr)}`
    );
  }
  if (!report) {
    throw new Error(
      `vitest anak tidak meninggalkan laporan JSON yang bisa dibaca.\nstdout:\n${tail(run.stdout)}\nstderr:\n${tail(run.stderr)}`
    );
  }
  return report;
}

/**
 * Seperti runVitest, tetapi anak justru harus gagal. Laporannya dikembalikan supaya
 * pemeriksaan bisa membaca apa yang dilaporkan anak.
 */
function runVitestExpectingFailure(args: string[], env: Record<string, string | undefined>): JsonReport {
  const run = spawnVitest(args, env);
  const report = reportOf();

  if (run.status === 0) {
    throw new Error(`vitest anak berhasil padahal seharusnya gagal.\nstdout:\n${tail(run.stdout)}\nstderr:\n${tail(run.stderr)}`);
  }
  if (!report) {
    throw new Error(
      `vitest anak gagal tanpa menulis laporan JSON.\nstdout:\n${tail(run.stdout)}\nstderr:\n${tail(run.stderr)}`
    );
  }
  return report;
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

// Tiga tes di bawah menjalankan vitest lagi sebagai proses baru, dan semuanya dilewati di
// Windows: jalur itu belum pernah dijalankan di sana, jadi tidak ada yang bisa diklaim untuk
// sistem operasi itu.
describe("DB test isolation", () => {
  afterAll(() => {
    if (reportDir) fs.rmSync(reportDir, { recursive: true, force: true });
  });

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
    CHILD_TIMEOUT
  );

  it.skipIf(process.platform === "win32")(
    "skips the live-database tests unless RUN_DB_TESTS=1 is set",
    () => {
      const skipped = runVitest(LIVE_DB_FILES, { RUN_DB_TESTS: undefined });
      let skippedCount = 0;
      for (const file of LIVE_DB_FILES) {
        const result = skipped.testResults.find((entry) => entry.name.endsWith(file));
        expect(result, `${file}: file tes tidak ada di laporan`).toBeDefined();
        // File yang gagal terkumpul tidak membawa tes apa pun, jadi kegagalannya diperiksa
        // dari status suitenya; pesannya menyebut sebabnya.
        expect(result!.status, `${file}: suite gagal\n${result!.message ?? ""}`).not.toBe("failed");
        expect(result!.assertionResults.length, `${file}: tidak ada tes yang terkumpul`).toBeGreaterThan(0);
        for (const test of result!.assertionResults) {
          expect(test.status, `${file}: ${test.title}`).toBe(SKIPPED);
        }
        skippedCount += result!.assertionResults.length;
      }
      expect(skipped.numPendingTests).toBe(skippedCount);
      expect(skipped.numFailedTests).toBe(0);
      expect(skipped.numFailedTestSuites).toBe(0);
      expect(skipped.success).toBe(true);

      // Dengan persetujuan eksplisit gerbangnya terbuka: tes itu dijalankan, bukan dilewati.
      const optedIn = runVitest(["tests/draft-auto-expiry.test.ts", "-t", DB_FREE_TEST], {
        RUN_DB_TESTS: "1",
      });
      expectPassed(optedIn, "tests/draft-auto-expiry.test.ts", DB_FREE_TEST);
    },
    CHILD_TIMEOUT
  );

  // Anak dari tes penjaga di bawah. Penjaga melempar kedua pemanggilan ini, jadi tesnya
  // lolos; yang menggagalkan berkasnya adalah afterAll penjaga, dan itulah yang diperiksa
  // induknya.
  it.skipIf(process.env[GUARD_PROBE] !== "1")(GUARD_PROBE_TEST, async () => {
    const { getSupabaseClient } = await import("../src/core/db/supabase.js");
    expect(() => getSupabaseClient()).toThrow("RUN_DB_TESTS=1");
    // Yang kedua lewat modul src, bukan langsung dari berkas ini: pemanggilan itu tetap
    // dikreditkan ke berkas tes yang menjalankannya.
    const { pingSupabaseHeartbeat } = await import("../src/core/db/heartbeat.js");
    await expect(pingSupabaseHeartbeat()).rejects.toThrow("RUN_DB_TESTS=1");
  });

  // Dilewati di Windows, dan di bawah RUN_DB_TESTS=1, tempat penjaga memang tidak aktif.
  it.skipIf(process.platform === "win32" || RUN_DB_TESTS)(
    "fails a test file that uses the Supabase client without opting in",
    () => {
      // RUN_DB_TESTS dihapus dari environment anak: penjaga hanya berlaku tanpa persetujuan.
      const failed = runVitestExpectingFailure([THIS_FILE, "-t", GUARD_PROBE_TEST], {
        RUN_DB_TESTS: undefined,
        [GUARD_PROBE]: "1",
      });

      expect(failed.success).toBe(false);
      const suite = failed.testResults.find((entry) => entry.name.endsWith(THIS_FILE));
      expect(suite, `${THIS_FILE}: file tes tidak ada di laporan`).toBeDefined();
      expect(testOf(failed, THIS_FILE, GUARD_PROBE_TEST).status).toBe("passed");
      // Kegagalannya datang dari afterAll penjaga, dan reporter JSON membawa pesannya utuh.
      // Ringkasan di baris pertama harus sudah cukup untuk menemukan pemanggilnya:
      // aturannya, jumlah pemanggilan, dan berkas tes yang memanggil klien.
      expect(suite!.status).toBe("failed");
      expect(suite!.message).toMatch(
        /^klien Supabase dipakai tanpa RUN_DB_TESTS=1: 2 pemanggilan dari tests\/db-test-isolation\.test\.ts\. /
      );
      expect(suite!.message).toContain("Jejak pemanggilan:");
    },
    CHILD_TIMEOUT
  );
});
