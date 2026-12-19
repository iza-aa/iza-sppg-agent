import { afterAll, expect, vi } from "vitest";

// Environment untuk tes. Nilai di sini di-set sebelum .env developer dibaca, dan
// dotenv tidak menimpa variabel yang sudah ada, jadi tes selalu memakai nilai ini.
// ID Telegram asli tidak boleh tertulis di repo: ini nilai dummy.

// Tes tidak boleh pernah membaca kredensial nyata dari .env: file tes yang memakai
// klien asli (lihat tests/repositories.test.ts) akan menulis ke database produksi
// kalau kredensial asli lolos terbaca. Karena itu semua kredensial dipasang lebih dulu
// sebagai dummy dengan `??=`: variabel yang di-export eksplisit di shell tetap menang
// atas dummy. SUPABASE_URL sengaja loopback: koneksi yang tidak sengaja langsung gagal,
// bukan mengenai server mana pun.
//
// Kredensial opsional ikut dinetralkan. Tanpa itu klien Google masih bisa membaca
// service-account.json asli (path-nya dari .env, atau ditulis dari BASE64/JSON oleh
// src/config/env.ts saat modulnya di-import) dan bot unit lain masih memakai token
// aslinya. Path service account di bawah sengaja tidak ada filenya.
//
// Tabel ini diekspor untuk tests/db-test-isolation.test.ts, yang memeriksanya lewat
// proses vitest baru dengan environment yang bersih.
export const TEST_DUMMY_ENV: Record<string, string> = {
  TELEGRAM_BOT_TOKEN_PATILA: "123456:test-token",
  GOOGLE_DRIVE_FOLDER_ID: "test-drive-folder",
  GOOGLE_SHEET_ID_MASTER: "test-sheet-master",
  GOOGLE_SHEET_ID_PATILA: "test-sheet-patila",
  GEMINI_API_KEYS: "test-gemini-key",
  SUPABASE_URL: "http://127.0.0.1:9",
  SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
  PRIMARY_SUPER_ADMIN_ID: "100000001",
  GOOGLE_SERVICE_ACCOUNT_PATH: "./service-account.test-placeholder.json",
  GOOGLE_SERVICE_ACCOUNT_BASE64: "",
  GOOGLE_SERVICE_ACCOUNT_JSON: "",
  TELEGRAM_BOT_TOKEN_UNIT2: "",
  TELEGRAM_BOT_TOKEN_UNIT3: "",
};

for (const [name, value] of Object.entries(TEST_DUMMY_ENV)) {
  process.env[name] ??= value;
}

// Penjaga kedua: tanpa RUN_DB_TESTS=1 tidak ada tes yang boleh memakai klien Supabase.
// Nilai dummy di atas hanya membuat koneksinya gagal. Pemanggilan yang galatnya ditelan
// try/catch (seperti sweep draf di src/core) lolos tanpa kabar, dan begitu kredensial
// asli kebetulan ter-export di shell pemanggilan itu mengenai database sungguhan.
// Karena itu setiap pemanggilan dicatat di sini dan dilempar, lalu afterAll di bawah
// membuat berkas tesnya gagal sambil menunjukkan jejak pemanggilannya. Berkas tes yang
// memang butuh klien Supabase me-mock modul ini sendiri, atau digerbangkan seperti
// tests/repositories.test.ts.
const supabaseClientCalls = vi.hoisted(() => [] as string[]);

vi.mock("../src/core/db/supabase.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/core/db/supabase.js")>();
  return {
    ...actual,
    getSupabaseClient: () => {
      if (process.env.RUN_DB_TESTS === "1") return actual.getSupabaseClient();
      supabaseClientCalls.push(new Error().stack ?? "(tanpa jejak)");
      throw new Error(
        "Tes memakai klien Supabase tanpa RUN_DB_TESTS=1. Mock src/core/db/supabase.js di berkas tes ini, atau gerbangkan tesnya."
      );
    },
  };
});

afterAll(() => {
  if (process.env.RUN_DB_TESTS === "1") return;
  expect(supabaseClientCalls, "klien Supabase dipakai tanpa RUN_DB_TESTS=1").toEqual([]);
});
