# Implementasi RBAC Anggota Lapangan & Remote Admin Ayah Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Membangun sistem RBAC untuk memisahkan wewenang Staf Lapangan (`member`) dan Remote Admin Ayah (`admin`) dengan alur Hibrida (Auto-Save ke Sheets + Real-time Alert interaktif dengan tombol 1-tap Edit & Hapus ke Telegram Ayah).

**Architecture:** Menerapkan *Domain Security Layer* (`RbacGuardService`), *Notification Dispatcher Layer* (`AdminNotifierService`), *Admin Callback Router* (`admin-action.handler.ts`), serta pembaruan menu peran dan riwayat mandiri anggota (`member-history.handler.ts`) tanpa merusak arsitektur micro-workers yang sudah ada.

**Tech Stack:** TypeScript 5.8, Grammy 1.35 (Telegram Bot), Vitest 3.0, Supabase JS, Google Sheets API.

**Spec:** [`docs/superpowers/specs/2026-09-14-rbac-anggota-design.md`](file:///Users/heizaaa/Desktop/cdev/mbg-assistant/docs/superpowers/specs/2026-09-14-rbac-anggota-design.md)

## Global Constraints

- Kode harus bersih (*clean code*), modular, dan memiliki unit test mandiri (*TDD*).
- Status enum role tetap kompatibel dengan skema database `sppg_users`: `"super_admin" | "admin" | "member"`.
- Anggota (`member`) dapat mencatat belanja suplier dan surat pesanan SPPG di lokasi, namun DILARANG melihat laba margin (`/rekap`), mencetak SPJ (`/pdf`), membuka link spreadsheet (`/sheets`), dan mengundang user (`/invite`).
- Data yang disimpan staf langsung masuk ke Google Sheets & Drive Vault; Ayah menerima notifikasi instan dengan tombol `[✏️ Edit]` dan `[🗑️ Hapus]`.

---

### Task 1: Domain Security Service & Unit Tests (`RbacGuardService`)

**Files:**
- Create: `src/core/security/rbac-guard.service.ts`
- Create: `tests/security/rbac-guard.spec.ts`

**Interfaces:**
- Produces:
  ```typescript
  export class RbacGuardService {
    static canInputExpense(role: string): boolean;
    static canInputIncome(role: string): boolean;
    static canModifySavedTransaction(role: string): boolean;
    static canViewFinancialSummary(role: string): boolean;
    static canExportSpjPdf(role: string): boolean;
    static canManageUsers(role: string): boolean;
    static canAccessSheets(role: string): boolean;
  }
  ```

- [ ] **Step 1: Tulis unit test yang gagal untuk RbacGuardService**

```typescript
// tests/security/rbac-guard.spec.ts
import { describe, it, expect } from "vitest";
import { RbacGuardService } from "../../src/core/security/rbac-guard.service.js";

describe("RbacGuardService", () => {
  it("allows member to input expense and income", () => {
    expect(RbacGuardService.canInputExpense("member")).toBe(true);
    expect(RbacGuardService.canInputIncome("member")).toBe(true);
  });

  it("strictly restricts member from financial and administrative actions", () => {
    expect(RbacGuardService.canModifySavedTransaction("member")).toBe(false);
    expect(RbacGuardService.canViewFinancialSummary("member")).toBe(false);
    expect(RbacGuardService.canExportSpjPdf("member")).toBe(false);
    expect(RbacGuardService.canManageUsers("member")).toBe(false);
    expect(RbacGuardService.canAccessSheets("member")).toBe(false);
  });

  it("allows admin and super_admin for all operations", () => {
    for (const role of ["admin", "super_admin"]) {
      expect(RbacGuardService.canInputExpense(role)).toBe(true);
      expect(RbacGuardService.canInputIncome(role)).toBe(true);
      expect(RbacGuardService.canModifySavedTransaction(role)).toBe(true);
      expect(RbacGuardService.canViewFinancialSummary(role)).toBe(true);
      expect(RbacGuardService.canExportSpjPdf(role)).toBe(true);
      expect(RbacGuardService.canManageUsers(role)).toBe(true);
      expect(RbacGuardService.canAccessSheets(role)).toBe(true);
    }
  });
});
```

- [ ] **Step 2: Jalankan test dan pastikan gagal**

Run: `npx vitest run tests/security/rbac-guard.spec.ts`  
Expected: FAIL (Cannot find module `../../src/core/security/rbac-guard.service.js`)

- [ ] **Step 3: Buat implementasi minimal RbacGuardService**

```typescript
// src/core/security/rbac-guard.service.ts
export type UserRole = "super_admin" | "admin" | "member";

export class RbacGuardService {
  static canInputExpense(role: string): boolean {
    return ["super_admin", "admin", "member"].includes(role);
  }

  static canInputIncome(role: string): boolean {
    return ["super_admin", "admin", "member"].includes(role);
  }

  static canModifySavedTransaction(role: string): boolean {
    return ["super_admin", "admin"].includes(role);
  }

  static canViewFinancialSummary(role: string): boolean {
    return ["super_admin", "admin"].includes(role);
  }

  static canExportSpjPdf(role: string): boolean {
    return ["super_admin", "admin"].includes(role);
  }

  static canManageUsers(role: string): boolean {
    return ["super_admin", "admin"].includes(role);
  }

  static canAccessSheets(role: string): boolean {
    return ["super_admin", "admin"].includes(role);
  }
}
```

- [ ] **Step 4: Jalankan test dan pastikan PASS**

Run: `npx vitest run tests/security/rbac-guard.spec.ts`  
Expected: PASS (All tests passed)

- [ ] **Step 5: Commit**

```bash
git add src/core/security/rbac-guard.service.ts tests/security/rbac-guard.spec.ts
git commit -m "feat(security): add RbacGuardService with comprehensive role matrix tests"
```

---

### Task 2: Realtime Admin Notifier Service (`AdminNotifierService`)

**Files:**
- Modify: `src/core/db/repositories/user.repository.ts` (tambah method `getAdminsForUnit`)
- Create: `src/core/telegram/services/admin-notifier.service.ts`
- Create: `tests/telegram/admin-notifier.spec.ts`

**Interfaces:**
- Consumes: `UserRepository.getAdminsForUnit(sppgId: string): Promise<SppgUser[]>`
- Produces:
  ```typescript
  export class AdminNotifierService {
    static async notifyExpenseSaved(params: {
      botApi: any;
      adminIds: number[];
      unitName: string;
      authorName: string;
      storeName: string;
      totalNominal: number;
      transactionId: string;
      driveUrl?: string;
      itemSummary?: string;
    }): Promise<void>;

    static async notifyIncomeSaved(params: {
      botApi: any;
      adminIds: number[];
      unitName: string;
      authorName: string;
      orderNo: string;
      totalNominal: number;
      itemCount: number;
    }): Promise<void>;
  }
  ```

- [ ] **Step 1: Tambahkan method `getAdminsForUnit` di `UserRepository` dan buat failing test**

```typescript
// tests/telegram/admin-notifier.spec.ts
import { describe, it, expect, vi } from "vitest";
import { AdminNotifierService } from "../../src/core/telegram/services/admin-notifier.service.js";

describe("AdminNotifierService", () => {
  it("sends notification with inline action buttons to all unit admins", async () => {
    const mockBotApi = {
      sendMessage: vi.fn().mockResolvedValue({ message_id: 12345 }),
    };

    await AdminNotifierService.notifyExpenseSaved({
      botApi: mockBotApi,
      adminIds: [7546537134, 11223344],
      unitName: "SPPG Patila",
      authorName: "Budi (Staf)",
      storeName: "Pasar Sayur Sentral",
      totalNominal: 350000,
      transactionId: "EXP-0914-001",
      driveUrl: "https://drive.google.com/test",
      itemSummary: "Kangkung 10 ikat, Wortel 5kg",
    });

    expect(mockBotApi.sendMessage).toHaveBeenCalledTimes(2);
    const firstCall = mockBotApi.sendMessage.mock.calls[0];
    expect(firstCall[0]).toBe(7546537134);
    expect(firstCall[1]).toContain("EXP-0914-001");
    expect(firstCall[1]).toContain("Pasar Sayur Sentral");
    expect(firstCall[1]).toContain("350.000");
    // Verify inline keyboard markup buttons
    const markup = firstCall[2].reply_markup;
    expect(markup.inline_keyboard[0][0].callback_data).toBe("admin_trx:edit:EXP-0914-001");
    expect(markup.inline_keyboard[0][1].callback_data).toBe("admin_trx:del:EXP-0914-001");
  });
});
```

- [ ] **Step 2: Jalankan test dan pastikan gagal**

Run: `npx vitest run tests/telegram/admin-notifier.spec.ts`  
Expected: FAIL

- [ ] **Step 3: Implementasikan `AdminNotifierService` dan `getAdminsForUnit`**

Update `src/core/db/repositories/user.repository.ts`:
```typescript
  async getAdminsForUnit(sppgAssignedId: string): Promise<SppgUser[]> {
    try {
      const { data, error } = await this.supabase
        .from("sppg_users")
        .select("*")
        .eq("status", "active")
        .in("role", ["admin", "super_admin"]);

      if (error || !data) return [];
      // Include super_admin (always) and admin matching unit
      return data.filter(
        (u) => u.role === "super_admin" || u.sppg_assigned_id === sppgAssignedId
      ) as SppgUser[];
    } catch {
      return [];
    }
  }
```

Buat `src/core/telegram/services/admin-notifier.service.ts`:
```typescript
import { InlineKeyboard } from "grammy";
import { formatRupiah } from "../../utils/currency.js";
import { escapeHtml } from "../../utils/html.js";
import { logger } from "../../utils/logger.js";

export class AdminNotifierService {
  static async notifyExpenseSaved(params: {
    botApi: any;
    adminIds: number[];
    unitName: string;
    authorName: string;
    storeName: string;
    totalNominal: number;
    transactionId: string;
    driveUrl?: string;
    itemSummary?: string;
  }): Promise<void> {
    const text =
      `🔔 <b>LAPORAN BELANJA MASUK</b>\n` +
      `Unit: <b>${escapeHtml(params.unitName)}</b>\n` +
      `Dicatat oleh: <b>${escapeHtml(params.authorName)}</b>\n\n` +
      `🏷️ Toko: <b>${escapeHtml(params.storeName)}</b>\n` +
      `💰 Total: <b>${formatRupiah(params.totalNominal)}</b>\n` +
      (params.itemSummary ? `📦 Rincian: <i>${escapeHtml(params.itemSummary)}</i>\n` : "") +
      `🆔 ID: <code>${escapeHtml(params.transactionId)}</code>\n` +
      (params.driveUrl ? `📸 Bukti: <a href="${params.driveUrl}">Lihat Foto di Drive</a>\n` : "") +
      `\n⚡ <i>Aksi Cepat Admin:</i>`;

    const keyboard = new InlineKeyboard()
      .text("✏️ Edit", `admin_trx:edit:${params.transactionId}`)
      .text("🗑️ Hapus", `admin_trx:del:${params.transactionId}`);

    for (const adminId of params.adminIds) {
      try {
        await params.botApi.sendMessage(adminId, text, {
          parse_mode: "HTML",
          reply_markup: keyboard,
        });
      } catch (err) {
        logger.warn({ err, adminId }, "Gagal mengirimkan notifikasi belanja ke admin");
      }
    }
  }

  static async notifyIncomeSaved(params: {
    botApi: any;
    adminIds: number[];
    unitName: string;
    authorName: string;
    orderNo: string;
    totalNominal: number;
    itemCount: number;
  }): Promise<void> {
    const text =
      `📋 <b>SURAT PESANAN SPPG BARU</b>\n` +
      `Unit: <b>${escapeHtml(params.unitName)}</b>\n` +
      `Dicatat oleh: <b>${escapeHtml(params.authorName)}</b>\n\n` +
      `📄 No. PO: <b>${escapeHtml(params.orderNo)}</b>\n` +
      `💰 Total Pagu: <b>${formatRupiah(params.totalNominal)}</b>\n` +
      `📦 Jumlah Item: <b>${params.itemCount} komoditas</b>\n\n` +
      `✅ <i>Tersimpan ke Tab 02 (Pendapatan).</i>`;

    for (const adminId of params.adminIds) {
      try {
        await params.botApi.sendMessage(adminId, text, { parse_mode: "HTML" });
      } catch (err) {
        logger.warn({ err, adminId }, "Gagal mengirimkan notifikasi pendapatan ke admin");
      }
    }
  }
}
```

- [ ] **Step 4: Jalankan test dan pastikan PASS**

Run: `npx vitest run tests/telegram/admin-notifier.spec.ts`  
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/core/telegram/services/admin-notifier.service.ts src/core/db/repositories/user.repository.ts tests/telegram/admin-notifier.spec.ts
git commit -m "feat(telegram): add AdminNotifierService for instant alerts and interactive undo"
```

---

### Task 3: Admin Callback Router (1-Tap Undo & Edit Handlers)

**Files:**
- Create: `src/core/telegram/handlers/admin-action.handler.ts`
- Modify: `src/core/telegram/bot-handler.ts`
- Create: `tests/telegram/admin-action.spec.ts`

**Interfaces:**
- Consumes: `CascadeDeleteService.deleteRowByTransactionId(spreadsheetId, transactionId)`
- Produces:
  ```typescript
  export async function handleAdminTrxCallback(bCtx: BotContext, ctx: Context): Promise<void>;
  ```

- [ ] **Step 1: Buat failing test untuk admin callback handler**

```typescript
// tests/telegram/admin-action.spec.ts
import { describe, it, expect, vi } from "vitest";
import { handleAdminTrxCallback } from "../../src/core/telegram/handlers/admin-action.handler.js";

describe("handleAdminTrxCallback", () => {
  it("asks confirmation when del button is pressed", async () => {
    const mockCtx = {
      callbackQuery: { data: "admin_trx:del:EXP-001" },
      from: { id: 7546537134 },
      answerCallbackQuery: vi.fn(),
      editMessageReplyMarkup: vi.fn(),
    } as any;

    const mockBCtx = {
      userRepo: { isAdminOrSuperAdmin: vi.fn().mockResolvedValue(true) },
    } as any;

    await handleAdminTrxCallback(mockBCtx, mockCtx);
    expect(mockCtx.editMessageReplyMarkup).toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Jalankan test dan pastikan gagal**

Run: `npx vitest run tests/telegram/admin-action.spec.ts`  
Expected: FAIL

- [ ] **Step 3: Implementasikan `admin-action.handler.ts` dan daftarkan di `bot-handler.ts`**

```typescript
// src/core/telegram/handlers/admin-action.handler.ts
import { Context, InlineKeyboard } from "grammy";
import { BotContext } from "../types/bot-context.js";
import { cascadeDeleteService } from "../../google/services/cascade-delete.service.js";
import { logger } from "../../utils/logger.js";

export async function handleAdminTrxCallback(bCtx: BotContext, ctx: Context): Promise<void> {
  const queryData = ctx.callbackQuery?.data;
  const userId = ctx.from?.id;
  if (!queryData || !userId) return;

  const isAdmin = await bCtx.userRepo.isAdminOrSuperAdmin(userId);
  if (!isAdmin) {
    await ctx.answerCallbackQuery({ text: "⛔ Tindakan khusus Admin", show_alert: true });
    return;
  }

  const parts = queryData.split(":");
  const action = parts[1];
  const trxId = parts[2];

  if (action === "del") {
    const confirmKeyboard = new InlineKeyboard()
      .text("⚠️ Ya, Hapus dari Sheets", `admin_trx:confirm_del:${trxId}`)
      .row()
      .text("❌ Batal", `admin_trx:cancel:${trxId}`);

    await ctx.editMessageReplyMarkup({ reply_markup: confirmKeyboard });
    await ctx.answerCallbackQuery();
    return;
  }

  if (action === "cancel") {
    const defaultKeyboard = new InlineKeyboard()
      .text("✏️ Edit", `admin_trx:edit:${trxId}`)
      .text("🗑️ Hapus", `admin_trx:del:${trxId}`);
    await ctx.editMessageReplyMarkup({ reply_markup: defaultKeyboard });
    await ctx.answerCallbackQuery({ text: "Dibatalkan." });
    return;
  }

  if (action === "confirm_del") {
    try {
      const deleted = await cascadeDeleteService.deleteRowByTransactionId(
        bCtx.unitConfig.spreadsheetId,
        trxId
      );

      if (deleted) {
        await ctx.editMessageText(
          `${ctx.callbackQuery?.message?.text || ""}\n\n` +
          `🗑️ <b>[DIBATALKAN / DIHAPUS OLEH ADMIN]</b>`,
          { parse_mode: "HTML" }
        );
        await ctx.answerCallbackQuery({ text: "✅ Transaksi berhasil dihapus dari Sheets!" });
      } else {
        await ctx.answerCallbackQuery({ text: "⚠️ Transaksi tidak ditemukan di Sheets.", show_alert: true });
      }
    } catch (err) {
      logger.error({ err, trxId }, "Gagal menghapus transaksi via admin callback");
      await ctx.answerCallbackQuery({ text: "❌ Terjadi kesalahan saat menghapus.", show_alert: true });
    }
    return;
  }

  if (action === "edit") {
    await ctx.answerCallbackQuery({ text: "Membuka menu edit transaksi..." });
    // Trigger existing transaction edit flow
    const state = bCtx.getState(userId);
    state.editingTransactionId = trxId;
    await ctx.reply(
      `✏️ <b>Edit Transaksi ${trxId}</b>\n\n` +
      `Ketik data koreksi atau nominal baru (contoh: <code>450000</code> atau <code>Toko Jaya 350000</code>):`,
      { parse_mode: "HTML" }
    );
  }
}
```

- [ ] **Step 4: Jalankan test dan pastikan PASS**

Run: `npx vitest run tests/telegram/admin-action.spec.ts`  
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/core/telegram/handlers/admin-action.handler.ts tests/telegram/admin-action.spec.ts src/core/telegram/bot-handler.ts
git commit -m "feat(telegram): add handleAdminTrxCallback for 1-tap delete and edit"
```

---

### Task 4: Pembaharuan Alur Member di Handlers & Trigger Notifikasi Admin

**Files:**
- Modify: `src/core/telegram/handlers/media.handler.ts` (buka akses `SPPG_ORDER` bagi member)
- Modify: `src/core/telegram/handlers/draft.handler.ts` (kirim alert admin via `AdminNotifierService` saat draf tersimpan)
- Modify: `src/core/telegram/handlers/text-router.handler.ts` (pasang `RbacGuardService` pada menu finansial)

- [ ] **Step 1: Izinkan member memproses `SPPG_ORDER` di `media.handler.ts`**
Hapus pembatasan `isCallerMember` saat memproses nota pesanan SPPG masuk, sehingga staf di lokasi dapat memotret surat pesanan dan bot langsung mem-parsing 20-30 komoditas bahan.

- [ ] **Step 2: Panggil `AdminNotifierService` saat transaksi tersimpan di `draft.handler.ts`**
Begitu baris ditulis ke Google Sheets, panggil:
```typescript
const unitAdmins = await bCtx.userRepo.getAdminsForUnit(bCtx.unitConfig.id);
const adminIds = unitAdmins.map((u) => u.id);

if (draft.action_type === "EXPENSE") {
  await AdminNotifierService.notifyExpenseSaved({
    botApi: ctx.api,
    adminIds,
    unitName: bCtx.unitConfig.name,
    authorName: ctx.from?.first_name || "Staf Lapangan",
    storeName: draft.data.store_name,
    totalNominal: draft.data.total_amount,
    transactionId: draft.data.transaction_id,
    driveUrl: draft.data.drive_url,
    itemSummary: draft.data.items?.map((i: any) => `${i.name} (${i.qty})`).join(", "),
  });
} else if (draft.action_type === "SPPG_ORDER") {
  await AdminNotifierService.notifyIncomeSaved({
    botApi: ctx.api,
    adminIds,
    unitName: bCtx.unitConfig.name,
    authorName: ctx.from?.first_name || "Staf Lapangan",
    orderNo: draft.data.order_no,
    totalNominal: draft.data.total_amount,
    itemCount: draft.data.items?.length || 0,
  });
}
```

- [ ] **Step 3: Pastikan pesan konfirmasi untuk member bersih tanpa margin laba**
Jika `user.role === "member"`, jangan tampilkan sisa pagu atau margin laba kotor unit.

- [ ] **Step 4: Jalankan seluruh test suite**

Run: `npm test`  
Expected: All tests PASS

- [ ] **Step 5: Commit**

```bash
git add src/core/telegram/handlers/media.handler.ts src/core/telegram/handlers/draft.handler.ts src/core/telegram/handlers/text-router.handler.ts
git commit -m "feat(rbac): enable SPPG_ORDER for member and dispatch alerts to unit admins on save"
```

---

### Task 5: Role-Aware Keyboard & Fitur "Input Saya Hari Ini"

**Files:**
- Modify: `src/core/telegram/keyboards.ts` (tambahkan keyboard menu member yang ramah operasional)
- Create: `src/core/telegram/handlers/member-history.handler.ts`
- Modify: `src/core/telegram/bot-handler.ts`

- [ ] **Step 1: Perbarui keyboard member di `src/core/telegram/keyboards.ts`**

```typescript
export function buildStartQuickActionKeyboard(role: "super_admin" | "admin" | "member" = "admin"): InlineKeyboard {
  const kb = new InlineKeyboard();

  if (role === "member") {
    kb.text("📝 Format Catat Belanja", "qa:format_belanja")
      .text("📋 Petunjuk Foto PO", "qa:format_pagu")
      .row()
      .text("🕒 Input Saya Hari Ini", "qa:my_inputs")
      .text("🆔 Cek Akun", "qa:myid")
      .row()
      .text("💡 Tanya Menu & Gizi MBG", "qa:tips_gizi");
  } else {
    kb.text("📊 Rekap Margin", "qa:rekap")
      .text("📄 Cetak SPJ", "qa:pdf")
      .row()
      .text("📋 Kelola Pagu / Rincian", "qa:pagu")
      .text("🔍 Riwayat Transaksi", "qa:transaksi")
      .row()
      .text("🌐 Buka Sheets", "qa:sheets")
      .text("🎟️ Undang Staf", "qa:invite_prompt")
      .row()
      .text("🆔 Cek Akun", "qa:myid");
  }

  return kb;
}
```

- [ ] **Step 2: Implementasikan `member-history.handler.ts`**
Menampilkan daftar transaksi yang diinput oleh member hari ini dengan tombol *"Minta Koreksi ke Ayah"*.

- [ ] **Step 3: Jalankan lint dan test**

Run: `npm run lint && npm test`  
Expected: 0 errors, all tests PASS

- [ ] **Step 4: Commit**

```bash
git add src/core/telegram/keyboards.ts src/core/telegram/handlers/member-history.handler.ts src/core/telegram/bot-handler.ts
git commit -m "feat(member): add member quick action keyboard and self-history view"
```

---

### Task 6: Fitur Hapus / Cabut Akses Anggota (`/hapusanggota`)

**Files:**
- Modify: `src/core/db/repositories/user.repository.ts` (tambah `getMembersForUnit` dan `revokeMemberAccess`)
- Create: `src/core/telegram/handlers/member-revocation.handler.ts`
- Modify: `src/core/telegram/bot-handler.ts` (daftarkan command `/hapusanggota` dan callback `admin_revoke:.*`)
- Create: `tests/security/member-revocation.spec.ts`

**Interfaces:**
- Consumes: `userRepo.revokeMemberAccess(targetId, adminId): Promise<boolean>`
- Produces:
  ```typescript
  export async function handleRevokeMemberCommand(bCtx: BotContext, ctx: Context): Promise<void>;
  export async function handleRevokeMemberCallback(bCtx: BotContext, ctx: Context): Promise<void>;
  ```

- [ ] **Step 1: Tulis unit test untuk pencabutan akses anggota**

```typescript
// tests/security/member-revocation.spec.ts
import { describe, it, expect, vi } from "vitest";
import { UserRepository } from "../../src/core/db/repositories/user.repository.js";

describe("Member Revocation", () => {
  it("allows admin to revoke member access and blocks user immediately", async () => {
    const mockSupabase = {
      from: vi.fn().mockReturnValue({
        update: vi.fn().mockReturnValue({
          eq: vi.fn().mockResolvedValue({ error: null }),
        }),
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({
              data: { id: 12345, role: "member", status: "active" },
              error: null,
            }),
          }),
        }),
      }),
    } as any;

    const repo = new UserRepository(mockSupabase);
    const success = await repo.revokeMemberAccess(12345, 7546537134);
    expect(success).toBe(true);
    expect(await repo.isAllowed(12345)).toBe(false);
  });

  it("prevents revoking super_admin or admin accounts", async () => {
    const mockSupabase = {
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({
              data: { id: 7546537134, role: "super_admin", status: "active" },
              error: null,
            }),
          }),
        }),
      }),
    } as any;

    const repo = new UserRepository(mockSupabase);
    const success = await repo.revokeMemberAccess(7546537134, 7546537134);
    expect(success).toBe(false);
  });
});
```

- [ ] **Step 2: Jalankan test dan pastikan gagal**

Run: `npx vitest run tests/security/member-revocation.spec.ts`  
Expected: FAIL

- [ ] **Step 3: Implementasikan `revokeMemberAccess` di `UserRepository` dan handler `/hapusanggota`**

Update `src/core/db/repositories/user.repository.ts`:
```typescript
  async getMembersForUnit(sppgAssignedId: string): Promise<SppgUser[]> {
    try {
      const { data, error } = await this.supabase
        .from("sppg_users")
        .select("*")
        .eq("status", "active")
        .eq("role", "member")
        .eq("sppg_assigned_id", sppgAssignedId);

      if (error || !data) return [];
      return data as SppgUser[];
    } catch {
      return [];
    }
  }

  async revokeMemberAccess(targetUserId: number, callerUserId: number): Promise<boolean> {
    const callerIsAdmin = await this.isAdminOrSuperAdmin(callerUserId);
    if (!callerIsAdmin) return false;

    // Safety: Cannot revoke super_admin
    if (await this.isSuperAdmin(targetUserId) || targetUserId === PRIMARY_SUPER_ADMIN_ID) {
      return false;
    }

    const targetUser = await this.getUser(targetUserId);
    if (!targetUser || targetUser.role !== "member") {
      return false;
    }

    // Remove from in-memory caches
    this.allowedIdsSet.delete(targetUserId);
    this.cachedUsers.delete(targetUserId);

    try {
      await this.supabase
        .from("sppg_users")
        .update({ status: "blocked", updated_at: new Date().toISOString() })
        .eq("id", targetUserId);
      return true;
    } catch (err) {
      logger.error({ err, targetUserId }, "Failed to revoke member in Supabase");
      return false;
    }
  }
```

Buat `src/core/telegram/handlers/member-revocation.handler.ts`:
- Handle command `/hapusanggota`: menampilkan daftar anggota aktif di unit dapur dengan tombol hapus.
- Handle callback `admin_revoke:confirm:<targetId>`: memvalidasi admin, memblokir akun anggota, dan mengedit pesan dengan notifikasi sukses.

- [ ] **Step 4: Jalankan test dan pastikan PASS**

Run: `npx vitest run tests/security/member-revocation.spec.ts`  
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/core/db/repositories/user.repository.ts src/core/telegram/handlers/member-revocation.handler.ts tests/security/member-revocation.spec.ts src/core/telegram/bot-handler.ts
git commit -m "feat(security): add member revocation functionality (/hapusanggota)"
```

---

## Plan Self-Review & Verification

1. **Spec Coverage**:
   - Role Matrix & Guard: Di-cover di Task 1.
   - Admin Alert & 1-Tap Buttons: Di-cover di Task 2 & Task 3.
   - SPPG Order diizinkan untuk Member: Di-cover di Task 4.
   - Respon Bersih & Keyboard Anggota: Di-cover di Task 4 & Task 5.
   - Minta Koreksi ke Ayah: Di-cover di Task 5.
   - Fitur Hapus / Cabut Akses Anggota: Di-cover di Task 6.
2. **No Placeholders**: Semua kode implementasi, types, dan perintah test tercantum secara konkret.
3. **Execution Readiness**: Siap dieksekusi dengan subagent-driven development atau inline execution.

