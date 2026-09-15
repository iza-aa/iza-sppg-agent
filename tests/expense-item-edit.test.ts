import { describe, it, expect } from "vitest";
import {
  buildExpenseItemListKeyboard,
  buildExpenseItemActionKeyboard,
  buildTransactionDetailKeyboard,
  buildTransactionEditMenuKeyboard,
  buildPaymentMethodKeyboard,
} from "../src/core/telegram/keyboards.js";
import { metaAgent } from "../src/core/ai/meta-agent.js";

describe("Expense Item Interactive Editing & Keyboards (Tab 05)", () => {
  it("should show [Rincian Bahan Belanja] button in transaction detail for expense transactions without emojis", () => {
    const kb = buildTransactionDetailKeyboard("EI001", "https://docs.google.com/spreadsheets/d/test", true);
    const json = JSON.stringify(kb);
    expect(json).toContain("Rincian Bahan Belanja");
    expect(json).toContain("v:exp_items:EI001");
    expect(json).toContain("Ubah Transaksi");
    expect(json).toContain("v:trx:editmenu:EI001");
  });

  it("should render all 20 commodities without cutting off at 15 and without emojis", () => {
    const twentyItems = Array.from({ length: 20 }, (_, i) => ({
      rowIndex: i + 2,
      itemName: `Bahan ${i + 1}`,
      qty: 10,
      unit: "kg",
      total: 100000,
    }));
    const kb = buildExpenseItemListKeyboard("EI006", twentyItems);
    const json = JSON.stringify(kb);

    // Verify all 20 items are rendered
    for (let i = 1; i <= 20; i++) {
      expect(json).toContain(`Bahan ${i} (10 kg)`);
      expect(json).toContain(`v:exp_it:EI006:${i + 1}`);
    }
    // Verify no broccoli emoji
    expect(json).not.toContain("🥦");
    expect(json).toContain("Kembali ke Detail Nota");
  });

  it("should build expense item action keyboard without emojis", () => {
    const kb = buildExpenseItemActionKeyboard("EI001", 5, "Beras Premium");
    const json = JSON.stringify(kb);

    expect(json).toContain("Ubah Nama Bahan");
    expect(json).toContain("v:exp_act:EI001:5:name");

    expect(json).toContain("Ubah Toko/Supplier");
    expect(json).toContain("v:exp_act:EI001:5:supplier");

    expect(json).toContain("Ubah Kuantitas");
    expect(json).toContain("v:exp_act:EI001:5:qty");

    expect(json).toContain("Ubah Harga Satuan");
    expect(json).toContain("v:exp_act:EI001:5:price");

    expect(json).toContain("Hapus Bahan Ini");
    expect(json).toContain("v:delit_ask:EI001:5");

    expect(json).toContain("Kembali ke Daftar Bahan");
    expect(json).toContain("v:exp_items:EI001");

    // Verify clean text without emojis
    expect(json).not.toContain("📝");
    expect(json).not.toContain("🏢");
    expect(json).not.toContain("⚖️");
    expect(json).not.toContain("💰");
    expect(json).not.toContain("🗑️");
  });

  it("should build transaction edit menu with choices for expense", () => {
    const kb = buildTransactionEditMenuKeyboard("EI006", true);
    const json = JSON.stringify(kb);

    expect(json).toContain("Rincian Bahan Belanja (Tab 05)");
    expect(json).toContain("v:exp_items:EI006");
    expect(json).toContain("Total Tagihan / Belanja");
    expect(json).toContain("v:trx:edit:EI006");
    expect(json).toContain("Nama Toko/Supplier");
    expect(json).toContain("v:trx:editsupp:EI006");
    expect(json).toContain("Metode Pembayaran");
    expect(json).toContain("v:trx:editmet:EI006");
  });

  it("should build payment method keyboard with standard methods", () => {
    const kb = buildPaymentMethodKeyboard("EI006");
    const json = JSON.stringify(kb);

    expect(json).toContain("Tunai");
    expect(json).toContain("v:trx:setmet:EI006:Tunai");
    expect(json).toContain("Transfer");
    expect(json).toContain("QRIS");
    expect(json).toContain("Tempo / Hutang");
  });
});

describe("MetaAgent Intent Routing for Transaction Editing & Rincian", () => {
  it("should route 'edit rincian pengeluaran ei006' directly to EXPENSE_ITEMS", async () => {
    const res = await metaAgent.classifyAndRoute("edit rincian pengeluaran ei006");
    expect(res).toEqual({
      type: "EXPENSE_ITEMS",
      expenseId: "ei006",
    });
  });

  it("should route 'rincian pengeluaran ei006' directly to EXPENSE_ITEMS", async () => {
    const res = await metaAgent.classifyAndRoute("rincian pengeluaran ei006");
    expect(res).toEqual({
      type: "EXPENSE_ITEMS",
      expenseId: "ei006",
    });
  });

  it("should route 'edit ei006' to EDIT_TRANSACTION without nominal", async () => {
    const res = await metaAgent.classifyAndRoute("edit ei006");
    expect(res).toEqual({
      type: "EDIT_TRANSACTION",
      transactionId: "ei006",
      newAmount: undefined,
    });
  });

  it("should route 'edit nominal ei006 850000' to EDIT_TRANSACTION with newAmount", async () => {
    const res = await metaAgent.classifyAndRoute("edit nominal ei006 850000");
    expect(res).toEqual({
      type: "EDIT_TRANSACTION",
      transactionId: "ei006",
      newAmount: 850000,
    });
  });

  it("should route 'edit supplier ei006 Toko Barokah' to EDIT_TRANSACTION with newSupplier", async () => {
    const res = await metaAgent.classifyAndRoute("edit supplier ei006 Toko Barokah");
    expect(res).toEqual({
      type: "EDIT_TRANSACTION",
      transactionId: "ei006",
      newAmount: undefined,
      newSupplier: "Toko Barokah",
    });
  });
});
