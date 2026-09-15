import { InlineKeyboard } from "grammy";
import { env } from "../../config/env.js";
import type { PaguOrderSummary, PaguRincianItem } from "../google/sheets.service.js";
import { formatRupiah } from "./formatter.js";

export function buildDraftConfirmationKeyboard(
  draftId: string,
  actionType: "SPPG_ORDER" | "SUPPLIER_EXPENSE",
  itemsCount?: number,
  hasMultiplePagu?: boolean
): InlineKeyboard {
  const kb = new InlineKeyboard();
  if (actionType === "SPPG_ORDER") {
    // Only display detail inspection button if there are more than 5 items (i.e. some items are hidden in summary)
    if (itemsCount && itemsCount > 5) {
      kb.text(`🔍 Lihat ${itemsCount} Rincian Bahan`, `v:viewitems:${draftId}`).row();
    }
    kb.text("✅ Ya, Simpan", `v:save:${draftId}`)
      .row()
      .text("✏️ Ubah", `v:edit:${draftId}`)
      .text("❌ Batal", `v:cancel:${draftId}`);
  } else {
    kb.text("🔄 Pilih Alokasi Anggaran", `v:pagu_pick:${draftId}`).row();
    kb.text("✅ Ya, Simpan", `v:save:${draftId}`)
      .row()
      .text("✏️ Ubah", `v:edit:${draftId}`)
      .text("❌ Batal", `v:cancel:${draftId}`);
  }
  return kb;
}

export function buildBackToDraftKeyboard(draftId: string): InlineKeyboard {
  return new InlineKeyboard()
    .text("🔙 Kembali ke Draf Ringkasan", `v:sub:back:${draftId}`)
    .row()
    .text("✅ Ya, Simpan", `v:save:${draftId}`);
}

export function buildEditSubmenuKeyboard(
  draftId: string,
  actionType: "SPPG_ORDER" | "SUPPLIER_EXPENSE" = "SUPPLIER_EXPENSE"
): InlineKeyboard {
  const kb = new InlineKeyboard();
  if (actionType === "SPPG_ORDER") {
    kb.text("📄 Ganti No PO", `v:sub:orderno:${draftId}`)
      .text("📅 Ganti Tanggal", `v:sub:date:${draftId}`)
      .row()
      .text("✍️ Ganti Penandatangan", `v:sub:signer:${draftId}`)
      .text("🔄 Ubah Jadi Belanja", `v:sub:switch_type:${draftId}`)
      .row()
      .text("🔙 Kembali ke Draf", `v:sub:back:${draftId}`);
  } else {
    kb.text("💰 Ganti Total Nominal", `v:sub:nominal:${draftId}`)
      .text("🏪 Ganti Nama Toko", `v:sub:name:${draftId}`)
      .row()
      .text("💳 Ganti Metode Bayar", `v:sub:method:${draftId}`)
      .text("📄 Ganti No Pagu", `v:sub:pagu:${draftId}`)
      .row()
      .text("📅 Ganti Tanggal", `v:sub:date:${draftId}`)
      .text("🔄 Ubah Jadi Pendapatan", `v:sub:switch_type:${draftId}`)
      .row()
      .text("🔙 Kembali ke Draf", `v:sub:back:${draftId}`);
  }
  return kb;
}

export function buildMissingExpenseFieldsKeyboard(
  draftId: string,
  opts: {
    isMissingAmount?: boolean;
    isMissingPayment?: boolean;
    isMissingSupplier?: boolean;
    isMissingItems?: boolean;
  }
): InlineKeyboard {
  const kb = new InlineKeyboard();
  if (opts.isMissingPayment) {
    kb.text("💵 Tunai / Cash", `v:draft:pay:cash:${draftId}`)
      .text("💳 Transfer Bank", `v:draft:pay:transfer:${draftId}`)
      .row();
  }
  if (opts.isMissingItems) {
    kb.text("📦 Masukkan Barang & Qty", `v:sub:item:${draftId}`).row();
  }
  if (opts.isMissingAmount) {
    kb.text("💰 Masukkan Nominal Belanja", `v:sub:nominal:${draftId}`).row();
  }
  if (opts.isMissingSupplier) {
    kb.text("🏪 Masukkan Nama Toko", `v:sub:name:${draftId}`).row();
  }
  kb.text("❌ Batalkan", `v:cancel:${draftId}`);
  return kb;
}

export function buildPaymentMethodPromptKeyboard(
  draftId: string,
  isMissingSupplier?: boolean
): InlineKeyboard {
  const kb = new InlineKeyboard();
  kb.text("💵 Tunai / Cash", `v:draft:pay:cash:${draftId}`)
    .text("💳 Transfer Bank", `v:draft:pay:transfer:${draftId}`)
    .row();
  if (isMissingSupplier) {
    kb.text("🏪 Masukkan Nama Toko", `v:sub:name:${draftId}`).row();
  }
  kb.text("❌ Batalkan", `v:cancel:${draftId}`);
  return kb;
}

export function buildSupplierNamePromptKeyboard(draftId: string): InlineKeyboard {
  return new InlineKeyboard()
    .text("🏪 Masukkan Nama Toko / Supplier", `v:sub:name:${draftId}`)
    .row()
    .text("❌ Batalkan", `v:cancel:${draftId}`);
}

export function buildOrderNoPromptKeyboard(draftId: string): InlineKeyboard {
  return new InlineKeyboard()
    .text("📄 Masukkan No PO Resmi", `v:sub:orderno:${draftId}`)
    .row()
    .text("❌ Batalkan", `v:cancel:${draftId}`);
}

export function buildPaymentMethodPickerKeyboard(draftId: string): InlineKeyboard {
  return new InlineKeyboard()
    .text("💵 Tunai / Cash", `v:draft:pay:cash:${draftId}`)
    .text("💳 Transfer Bank", `v:draft:pay:transfer:${draftId}`)
    .row()
    .text("🔙 Kembali ke Draf", `v:sub:back:${draftId}`);
}

function formatMenuDateLabel(rawDate?: string): string {
  if (!rawDate) return "Menu";
  const m = rawDate.match(/^\d{4}-(\d{2})-(\d{2})$/);
  if (m) {
    const months = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Ags", "Sep", "Okt", "Nov", "Des"];
    const monthIdx = parseInt(m[1], 10) - 1;
    const day = m[2];
    const monthName = months[monthIdx] || m[1];
    return `${day} ${monthName}`;
  }
  return rawDate.replace(/^\d{4}-/, "");
}

function extractShortId(trxId?: string): string {
  if (!trxId) return "";
  const parts = trxId.split("-");
  return parts[parts.length - 1] || trxId;
}

export function buildPaguSelectorKeyboard(
  draftId: string,
  candidates: Array<{ sppg_ref_no: string; transaction_id?: string; order_date: string; item_name: string; remaining_qty: number; unit: string; supplier_name: string }>
): InlineKeyboard {
  const kb = new InlineKeyboard();
  const seen = new Set<string>();
  candidates.slice(0, 5).forEach((c) => {
    if (seen.has(c.sppg_ref_no)) return;
    seen.add(c.sppg_ref_no);
    const shortId = extractShortId(c.transaction_id);
    const idPrefix = shortId ? `[${shortId}] ` : "";
    const dateLabel = formatMenuDateLabel(c.order_date);
    const label = `${idPrefix}${c.sppg_ref_no} (${dateLabel})`;
    kb.text(label, `v:pagu_set:${draftId}:${c.sppg_ref_no}`).row();
  });
  kb.text("🚫 Belanja Tambahan (Non-Pendapatan)", `v:pagu_set:${draftId}:-`).row();
  kb.text("🔙 Kembali ke Draf", `v:sub:back:${draftId}`);
  return kb;
}

export function buildPaguPromptKeyboard(
  draftId: string,
  candidates: Array<{
    sppg_ref_no: string;
    transaction_id?: string;
    order_date?: string;
    item_name?: string;
    remaining_qty?: number;
    unit?: string;
    supplier_name?: string;
    match_score?: number;
  }>
): InlineKeyboard {
  const kb = new InlineKeyboard();
  const seen = new Set<string>();

  // Prioritize candidates with positive match scores (unfulfilled & matching items)
  const hasMatches = candidates.some((c) => (c.match_score || 0) > 0);
  const prioritized = hasMatches
    ? candidates.filter((c) => (c.match_score || 0) > 0).slice(0, 4)
    : candidates.slice(0, 3);

  prioritized.forEach((c) => {
    if (seen.has(c.sppg_ref_no)) return;
    seen.add(c.sppg_ref_no);
    const shortId = extractShortId(c.transaction_id);
    const idPrefix = shortId ? `[${shortId}] ` : "";
    const dateLabel = formatMenuDateLabel(c.order_date);
    const star = (c.match_score || 0) > 0 ? "⭐ " : "";
    const label = `${star}${idPrefix}${c.sppg_ref_no} (${dateLabel})`;
    kb.text(label, `v:pagu_set:${draftId}:${c.sppg_ref_no}`).row();
  });

  kb.text("📋 Bukan Di Atas (Lihat Semua PO)", `v:pagu_browse:${draftId}`).row();
  kb.text("🚫 Belanja Tambahan (Non-Pendapatan)", `v:pagu_set:${draftId}:-`).row();
  kb.text("❌ Batalkan Draf", `v:cancel:${draftId}`);
  return kb;
}

export function buildPaguBrowseKeyboard(
  draftId: string,
  candidates: Array<{
    sppg_ref_no: string;
    transaction_id?: string;
    order_date?: string;
    item_name?: string;
  }>
): InlineKeyboard {
  const kb = new InlineKeyboard();
  const seen = new Set<string>();

  candidates.forEach((c) => {
    if (seen.has(c.sppg_ref_no)) return;
    seen.add(c.sppg_ref_no);
    const shortId = extractShortId(c.transaction_id);
    const idPrefix = shortId ? `[${shortId}] ` : "";
    const dateLabel = formatMenuDateLabel(c.order_date);
    const label = `${idPrefix}${c.sppg_ref_no} (${dateLabel})`;
    kb.text(label, `v:pagu_set:${draftId}:${c.sppg_ref_no}`).row();
  });

  kb.text("🔙 Kembali ke Rekomendasi", `v:pagu_back_rec:${draftId}`).row();
  kb.text("🚫 Belanja Tambahan (Non-Pendapatan)", `v:pagu_set:${draftId}:-`).row();
  kb.text("❌ Batalkan Draf", `v:cancel:${draftId}`);
  return kb;
}

export function buildCancelInputKeyboard(draftId: string): InlineKeyboard {
  return new InlineKeyboard().text("❌ Batalkan Koreksi", `v:sub:back:${draftId}`);
}

export function buildRekapActionKeyboard(sheetUrl: string, sppgId: string): InlineKeyboard {
  return new InlineKeyboard()
    .text("📄 Cetak PDF Resmi SPJ", `v:rekap:pdf:${sppgId}`)
    .url("🌐 Buka Google Sheets", sheetUrl);
}

/**
 * Multi-Unit Sheet Selector: Direct links to all spreadsheets
 */
export function buildMultiSheetSelectorKeyboard(currentUnitId?: string): InlineKeyboard {
  const patilaUrl = `https://docs.google.com/spreadsheets/d/${env.GOOGLE_SHEET_ID_PATILA}/edit`;
  const unit2Url = env.GOOGLE_SHEET_ID_UNIT2
    ? `https://docs.google.com/spreadsheets/d/${env.GOOGLE_SHEET_ID_UNIT2}/edit`
    : "";
  const unit3Url = env.GOOGLE_SHEET_ID_UNIT3
    ? `https://docs.google.com/spreadsheets/d/${env.GOOGLE_SHEET_ID_UNIT3}/edit`
    : "";
  const masterUrl = `https://docs.google.com/spreadsheets/d/${env.GOOGLE_SHEET_ID_MASTER}/edit`;

  const kb = new InlineKeyboard();

  kb.url("📊 SPPG Patila (Unit 1)", patilaUrl);
  if (unit2Url) {
    kb.row().url("🏢 SPPG Buangin", unit2Url);
  }
  if (unit3Url) {
    kb.row().url("🏢 SPPG Dapur Unit 3", unit3Url);
  }
  kb.row().url("👑 Master Dashboard BGN", masterUrl);

  return kb;
}

/**
 * Sub-menu picker for choosing between Pendapatan (Tab 02) and Pengeluaran (Tab 04)
 */
export function buildTransactionHistoryPickerKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text("📈 Riwayat Pendapatan", "v:tx:list:income:8")
    .text("📉 Riwayat Pengeluaran", "v:tx:list:expense:8")
    .row()
    .text("🏠 Menu Utama", "qa:menu");
}

/**
 * Keyboard for listing recent transactions with detail drill-down
 */
export function buildTransactionListKeyboard(
  transactions: Array<{ id: string; title: string; amount: number }>,
  filterType: "all" | "expense" | "income" = "all"
): InlineKeyboard {
  const kb = new InlineKeyboard();
  for (const trx of transactions.slice(0, 5)) {
    const formattedAmt = new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      maximumFractionDigits: 0,
    }).format(trx.amount);
    kb.text(`🔍 ${trx.title.slice(0, 16)} (${formattedAmt})`, `v:trx:view:${trx.id}`).row();
  }
  kb.text("🔙 Pilih Riwayat Lain", "v:tx:picker")
    .text("🏠 Menu Utama", "qa:menu");
  return kb;
}

/**
 * Actions available on a specific transaction (Edit nominal, Delete, Back)
 */
export function buildTransactionDetailKeyboard(transactionId: string, sheetUrl?: string, isExpense = false): InlineKeyboard {
  const kb = new InlineKeyboard();
  if (isExpense) {
    kb.text("Rincian Bahan Belanja", `v:exp_items:${transactionId}`).row();
  }
  kb.text("Ubah Transaksi", `v:trx:editmenu:${transactionId}`)
    .text("Hapus Transaksi", `v:trx:del:${transactionId}`);

  if (sheetUrl) {
    kb.row().url("Lihat di Spreadsheet", sheetUrl);
  }
  kb.row().text("Kembali ke Daftar", "v:trx:list");
  return kb;
}

/**
 * Lists all child items of an expense with 1-tap select buttons
 */
export function buildExpenseItemListKeyboard(
  expenseId: string,
  items: Array<{ rowIndex: number; itemName: string; qty: number; unit: string; total: number }>,
  page = 0,
  pageSize = 20
): InlineKeyboard {
  const kb = new InlineKeyboard();
  const totalPages = Math.ceil(items.length / pageSize) || 1;
  const actualPage = Math.min(Math.max(0, page), totalPages - 1);
  const displayItems = items.length <= 25 ? items : items.slice(actualPage * pageSize, (actualPage + 1) * pageSize);

  displayItems.forEach((item) => {
    const label = `${item.itemName} (${item.qty} ${item.unit || "unit"}) - ${formatRupiah(item.total)}`;
    kb.text(label.length > 40 ? label.slice(0, 38) + "…" : label, `v:exp_it:${expenseId}:${item.rowIndex}`).row();
  });

  if (items.length > 25 && totalPages > 1) {
    if (actualPage > 0) {
      kb.text("< Sebelumnya", `v:exp_items:${expenseId}:${actualPage - 1}`);
    }
    kb.text(`${actualPage + 1} / ${totalPages}`, "noop");
    if (actualPage < totalPages - 1) {
      kb.text("Selanjutnya >", `v:exp_items:${expenseId}:${actualPage + 1}`);
    }
    kb.row();
  }

  kb.text("Kembali ke Detail Nota", `v:trx:view:${expenseId}`);
  return kb;
}

/**
 * Action choices for a specific expense child item (Name, Supplier, Qty, Price)
 */
export function buildExpenseItemActionKeyboard(
  expenseId: string,
  rowIndex: number,
  itemName: string
): InlineKeyboard {
  return new InlineKeyboard()
    .text("Ubah Nama Bahan", `v:exp_act:${expenseId}:${rowIndex}:name`)
    .text("Ubah Toko/Supplier", `v:exp_act:${expenseId}:${rowIndex}:supplier`)
    .row()
    .text("Ubah Kuantitas", `v:exp_act:${expenseId}:${rowIndex}:qty`)
    .text("Ubah Harga Satuan", `v:exp_act:${expenseId}:${rowIndex}:price`)
    .row()
    .text("Hapus Bahan Ini", `v:delit_ask:${expenseId}:${rowIndex}`)
    .row()
    .text("Kembali ke Daftar Bahan", `v:exp_items:${expenseId}`);
}

/**
 * Menu to pick which field of a transaction to edit (Tab 05, Nominal, Supplier, Payment Method)
 */
export function buildTransactionEditMenuKeyboard(
  transactionId: string,
  isExpense = false
): InlineKeyboard {
  const kb = new InlineKeyboard();
  if (isExpense) {
    kb.text("Rincian Bahan Belanja (Tab 05)", `v:exp_items:${transactionId}`).row();
    kb.text("Total Tagihan / Belanja", `v:trx:edit:${transactionId}`)
      .text("Nama Toko/Supplier", `v:trx:editsupp:${transactionId}`).row();
    kb.text("Metode Pembayaran", `v:trx:editmet:${transactionId}`).row();
  } else {
    kb.text("Alokasi Pagu Bahan (Tab 03)", `v:pagu_pick:${transactionId}`).row();
    kb.text("Total Penerimaan", `v:trx:edit:${transactionId}`).row();
  }
  kb.text("Batal / Kembali", `v:trx:view:${transactionId}`);
  return kb;
}

/**
 * Choice of payment method
 */
export function buildPaymentMethodKeyboard(transactionId: string): InlineKeyboard {
  return new InlineKeyboard()
    .text("Tunai", `v:trx:setmet:${transactionId}:Tunai`)
    .text("Transfer", `v:trx:setmet:${transactionId}:Transfer`)
    .row()
    .text("QRIS", `v:trx:setmet:${transactionId}:QRIS`)
    .text("Tempo / Hutang", `v:trx:setmet:${transactionId}:Tempo`)
    .row()
    .text("Batal", `v:trx:editmenu:${transactionId}`);
}

/**
 * Confirmation keyboard before permanent deletion
 */
export function buildDeleteConfirmKeyboard(transactionId: string): InlineKeyboard {
  return new InlineKeyboard()
    .text("🗑️ Ya, Hapus Sekarang", `v:trx:delyes:${transactionId}`)
    .text("❌ Batalkan", `v:trx:view:${transactionId}`);
}

/**
 * Confirmation keyboard before batch deletion of multiple transactions
 */
export function buildDeleteBatchTransactionsKeyboard(count: number): InlineKeyboard {
  return new InlineKeyboard()
    .text(`🗑️ Ya, Hapus Semua (${count} Transaksi)`, "v:trx:delbatch:yes")
    .text("❌ Batalkan", "v:trx:delbatch:no");
}

/**
 * Confirmation keyboard before deleting a specific child item from Tab 05
 */
export function buildDeleteChildItemKeyboard(expenseId: string, itemIndex?: number, itemCount = 1): InlineKeyboard {
  const label = itemCount > 1 ? `🗑️ Ya, Hapus ${itemCount} Bahan Ini` : "🗑️ Ya, Hapus Bahan";
  const callback = itemIndex !== undefined ? `v:delit_yes:${expenseId}:${itemIndex}` : `v:delit_yes:${expenseId}`;
  return new InlineKeyboard()
    .text(label, callback)
    .text("❌ Batalkan", `v:delit_no:${expenseId}`);
}

/**
 * Confirmation keyboard before deleting a specific child item from Tab 03 (Pagu)
 */
export function buildDeletePaguItemKeyboard(orderNo: string, itemIndex?: number, itemCount = 1): InlineKeyboard {
  const label = itemCount > 1 ? `🗑️ Ya, Hapus ${itemCount} Pagu Ini` : "🗑️ Ya, Hapus Pagu";
  const callback = itemIndex !== undefined ? `v:delpg_yes:${orderNo}:${itemIndex}` : `v:delpg_yes:${orderNo}`;
  return new InlineKeyboard()
    .text(label, callback)
    .text("❌ Batalkan", `v:delpg_no:${orderNo}`);
}

/**
 * Confirmation keyboard before applying an edit to Google Sheets
 */
export function buildEditConfirmKeyboard(transactionId: string, newAmount: number): InlineKeyboard {
  return new InlineKeyboard()
    .text("✅ Terapkan Perubahan", `v:trx:applyedit:${transactionId}:${newAmount}`)
    .text("❌ Batalkan", `v:trx:view:${transactionId}`);
}

/**
 * Role-aware Start Quick Action Keyboard
 * Displayed on /start or welcome message for instant 1-tap operation
 */
export function buildStartQuickActionKeyboard(role: "super_admin" | "admin" | "member" = "admin"): InlineKeyboard {
  const kb = new InlineKeyboard();

  if (role === "member") {
    kb.text("✍️ Format Belanja", "qa:format_belanja")
      .text("📋 Panduan Foto PO", "qa:format_pagu")
      .row()
      .text("🕒 Input Saya Hari Ini", "qa:my_inputs")
      .text("🆔 Cek Akun", "qa:myid")
      .row()
      .text("💡 Tanya Menu & Gizi MBG", "qa:tips_gizi");
  } else {
    kb.text("📊 Rekap Margin", "qa:rekap")
      .text("📄 Cetak SPJ", "qa:pdf")
      .row()
      .text("📋 Kelola Pagu", "qa:pagu")
      .text("🔍 Riwayat Transaksi", "qa:transaksi")
      .row()
      .text("🌐 Buka Sheets", "qa:sheets")
      .text("🎟️ Undang Staf", "qa:invite_prompt")
      .row()
      .text("👥 Kelola / Hapus Staf", "qa:manage_members")
      .text("🆔 Cek Akun", "qa:myid");
  }

  return kb;
}

/**
 * 1-Tap Invite Role Picker (Admin vs Member)
 */
export function buildInviteRolePickerKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text("👨‍💼 Undang Admin (Operator SPPG)", "qa:geninvite:admin")
    .row()
    .text("🧑‍🍳 Undang Member (Staf Belanja)", "qa:geninvite:member")
    .row()
    .text("❌ Batalkan", "qa:invite_cancel");
}

/**
 * Lists active Pagu Orders for selection
 */
export function buildPaguOrderListKeyboard(orders: PaguOrderSummary[]): InlineKeyboard {
  const kb = new InlineKeyboard();
  for (const o of orders.slice(0, 8)) {
    const formattedAmt = new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      maximumFractionDigits: 0,
    }).format(o.totalAmount);
    let dateLabel = "Menu";
    if (o.orderDate && o.orderDate !== "-") {
      const cleanDate = o.orderDate.split(" ")[0];
      dateLabel = cleanDate.replace(/^\d{4}-/, "");
    }
    const idShort = o.transactionId ? o.transactionId.replace(/^SPPG\d+-/i, "") : "";
    const tag = idShort ? `[${idShort}] ` : "";
    const cleanPo = o.orderNo.replace(/^PO[-\s_/-]*/i, "");
    kb.text(`📅 ${tag}${cleanPo} (${dateLabel} - ${formattedAmt})`, `v:pagu_ord:${o.orderNo}`).row();
  }
  kb.text("🔙 Kembali ke Menu Utama", "qa:start");
  return kb;
}

/**
 * Lists paginated ingredients in a Pagu Order
 */
export function buildPaguItemListKeyboard(
  orderNo: string,
  items: PaguRincianItem[],
  page = 0,
  pageSize = 6
): InlineKeyboard {
  const kb = new InlineKeyboard();
  const startIdx = page * pageSize;
  const pageItems = items.slice(startIdx, startIdx + pageSize);

  for (const it of pageItems) {
    const formattedPrice = new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      maximumFractionDigits: 0,
    }).format(it.price);
    const label = `${it.itemIndex}. ${it.itemName} (${it.qty} ${it.unit} @ ${formattedPrice})`;
    kb.text(label.slice(0, 38), `v:pagu_it:${orderNo}:${it.rowIndex}`).row();
  }

  // Pagination navigation row
  const navRow: { text: string; data: string }[] = [];
  if (page > 0) {
    navRow.push({ text: "⬅️ Sebelumnya", data: `v:pagu_page:${orderNo}:${page - 1}` });
  }
  if (startIdx + pageSize < items.length) {
    navRow.push({ text: "Berikutnya ➡️", data: `v:pagu_page:${orderNo}:${page + 1}` });
  }

  if (navRow.length > 0) {
    navRow.forEach((btn) => kb.text(btn.text, btn.data));
    kb.row();
  }

  kb.text("➕ Tambah Bahan Baru di PO Ini", `v:pagu_add:${orderNo}`).row();
  kb.text("🔙 Kembali ke Daftar PO", "v:pagu_orders");
  return kb;
}

/**
 * Action choices for a specific Pagu item (Qty, Price, Supplier)
 */
export function buildPaguItemActionKeyboard(
  orderNo: string,
  rowIndex: number,
  itemName: string
): InlineKeyboard {
  return new InlineKeyboard()
    .text("📝 Ubah Uraian Bahan", `v:pagu_act:${orderNo}:${rowIndex}:name`)
    .row()
    .text("✏️ Ubah Kuantitas", `v:pagu_act:${orderNo}:${rowIndex}:qty`)
    .text("💰 Ubah Harga Pagu", `v:pagu_act:${orderNo}:${rowIndex}:price`)
    .row()
    .text("🏪 Ubah Target Supplier", `v:pagu_act:${orderNo}:${rowIndex}:supplier`)
    .row()
    .text("🔙 Kembali ke Rincian Bahan", `v:pagu_ord:${orderNo}`);
}

/**
 * Confirmation keyboard before executing Pagu item update
 */
export function buildPaguItemEditConfirmKeyboard(
  orderNo: string,
  rowIndex: number,
  field: string,
  newValue: string
): InlineKeyboard {
  return new InlineKeyboard()
    .text("✅ Terapkan Perubahan", `v:pagu_apply:${orderNo}:${rowIndex}:${field}:${encodeURIComponent(newValue)}`)
    .row()
    .text("❌ Batalkan", `v:pagu_it:${orderNo}:${rowIndex}`);
}

/**
 * 1-Shot Conversational Pagu Modification: Immediate confirm keyboard
 */
export function buildPaguOneShotConfirmKeyboard(draftId: string): InlineKeyboard {
  return new InlineKeyboard()
    .text("✅ Ya, Terapkan ke Spreadsheet", `v:p1s_ok:${draftId}`)
    .row()
    .text("❌ Batalkan", `v:p1s_c:${draftId}`);
}

/**
 * 1-Shot Conversational: Smart clarification when item is not in order
 */
export function buildPaguClarifyAddOrReplaceKeyboard(draftId: string): InlineKeyboard {
  return new InlineKeyboard()
    .text("➕ Tambah Sebagai Bahan Baru", `v:p1s_add:${draftId}`)
    .row()
    .text("🔄 Ganti Bahan yang Sudah Ada", `v:p1s_rep:${draftId}:0`)
    .row()
    .text("❌ Batalkan", `v:p1s_c:${draftId}`);
}

/**
 * 1-Shot Conversational: List existing items for user to choose which one to replace
 */
export function buildPaguItemPickForReplaceKeyboard(
  draftId: string,
  items: PaguRincianItem[],
  page = 0,
  pageSize = 5
): InlineKeyboard {
  const kb = new InlineKeyboard();
  const startIdx = page * pageSize;
  const pageItems = items.slice(startIdx, startIdx + pageSize);

  for (const it of pageItems) {
    const formattedPrice = new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      maximumFractionDigits: 0,
    }).format(it.price);
    const label = `${it.itemIndex}. ${it.itemName} (${it.qty} ${it.unit} @ ${formattedPrice})`;
    kb.text(label.slice(0, 38), `v:p1s_pk:${draftId}:${it.rowIndex}`).row();
  }

  // Navigation row if pagination needed
  const navRow: { text: string; data: string }[] = [];
  if (page > 0) {
    navRow.push({ text: "⬅️ Sebelumnya", data: `v:p1s_rep:${draftId}:${page - 1}` });
  }
  if (startIdx + pageSize < items.length) {
    navRow.push({ text: "Berikutnya ➡️", data: `v:p1s_rep:${draftId}:${page + 1}` });
  }
  if (navRow.length > 0) {
    navRow.forEach((btn) => kb.text(btn.text, btn.data));
    kb.row();
  }

  kb.text("❌ Batalkan", `v:p1s_c:${draftId}`);
  return kb;
}

/**
 * 1-Shot Conversational: Unbudgeted expense item options (Non-Pagu vs Register to Pagu First)
 */
export function buildUnbudgetedExpenseKeyboard(draftId: string): InlineKeyboard {
  return new InlineKeyboard()
    .text("📦 Simpan sbg Belanja Non-Pagu", `v:p1s_np:${draftId}`)
    .row()
    .text("➕ Daftarkan ke Pagu Anggaran Dulu", `v:p1s_regp:${draftId}`)
    .row()
    .text("❌ Batalkan", `v:p1s_c:${draftId}`);
}

/**
 * 1-Shot Conversational: Quick pagu ceiling price picker
 */
export function buildPaguPricePickerKeyboard(draftId: string, basePrice: number): InlineKeyboard {
  const p10 = Math.round(basePrice * 1.1);
  const p15 = Math.round(basePrice * 1.15);
  const fmt = (n: number) => `Rp ${n.toLocaleString("id-ID")}`;

  return new InlineKeyboard()
    .text(`💡 Sama dg Beli (${fmt(basePrice)})`, `v:p1s_sp:${draftId}:${basePrice}`)
    .row()
    .text(`📈 Plafon +10% (${fmt(p10)})`, `v:p1s_sp:${draftId}:${p10}`)
    .row()
    .text(`📈 Plafon +15% (${fmt(p15)})`, `v:p1s_sp:${draftId}:${p15}`)
    .row()
    .text("❌ Batalkan", `v:p1s_c:${draftId}`);
}

/**
 * Panduan keyboard — displayed after /panduan /help /bantuan command.
 * Provides 1-tap shortcuts to all major features and link to full guideline sheet.
 */
export function buildPanduanKeyboard(sheetUrl: string, unitId: string): InlineKeyboard {
  return new InlineKeyboard()
    .text("✍️ Format Belanja", "qa:format_belanja")
    .text("📊 Rekap Margin", "qa:rekap")
    .row()
    .text("📋 Kelola Pagu", "qa:pagu")
    .text("🗑️ Hapus Transaksi", "qa:transaksi")
    .row()
    .url("📗 Buka Panduan Lengkap (Sheets)", sheetUrl)
    .row()
    .text("🏠 Menu Utama", "qa:menu");
}

export function buildCancelItemAdditionKeyboard(): InlineKeyboard {
  return new InlineKeyboard().text("❌ Batalkan", "v:item_add:cancel");
}
