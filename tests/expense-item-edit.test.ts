import { describe, it, expect } from "vitest";
import {
  buildExpenseItemListKeyboard,
  buildExpenseItemActionKeyboard,
  buildTransactionDetailKeyboard,
} from "../src/core/telegram/keyboards.js";

describe("Expense Item Interactive Editing & Keyboards (Tab 05)", () => {
  it("should show [📋 Rincian Bahan] button in transaction detail for expense transactions", () => {
    const kb = buildTransactionDetailKeyboard("EI001", "https://docs.google.com/spreadsheets/d/test", true);
    const json = JSON.stringify(kb);
    expect(json).toContain("📋 Rincian Bahan");
    expect(json).toContain("v:exp_items:EI001");
  });

  it("should NOT show [📋 Rincian Bahan] button for income transactions", () => {
    const kb = buildTransactionDetailKeyboard("II001", "https://docs.google.com/spreadsheets/d/test", false);
    const json = JSON.stringify(kb);
    expect(json).not.toContain("📋 Rincian Bahan");
    expect(json).not.toContain("v:exp_items:II001");
  });

  it("should build expense item list keyboard with individual item selection buttons", () => {
    const items = [
      { rowIndex: 2, itemName: "Beras Premium", qty: 50, unit: "kg", total: 750000 },
      { rowIndex: 3, itemName: "Minyak Goreng", qty: 10, unit: "liter", total: 150000 },
    ];
    const kb = buildExpenseItemListKeyboard("EI001", items);
    const json = JSON.stringify(kb);

    expect(json).toContain("Beras Premium");
    expect(json).toContain("v:exp_it:EI001:2");
    expect(json).toContain("Minyak Goreng");
    expect(json).toContain("v:exp_it:EI001:3");
    expect(json).toContain("🔙 Kembali ke Detail Nota");
    expect(json).toContain("v:trx:view:EI001");
  });

  it("should build expense item action keyboard with name, supplier, qty, price, and delete buttons", () => {
    const kb = buildExpenseItemActionKeyboard("EI001", 5, "Beras Premium");
    const json = JSON.stringify(kb);

    expect(json).toContain("📝 Ubah Nama Bahan");
    expect(json).toContain("v:exp_act:EI001:5:name");

    expect(json).toContain("🏢 Ubah Toko/Supplier");
    expect(json).toContain("v:exp_act:EI001:5:supplier");

    expect(json).toContain("⚖️ Ubah Kuantitas");
    expect(json).toContain("v:exp_act:EI001:5:qty");

    expect(json).toContain("💰 Ubah Harga Satuan");
    expect(json).toContain("v:exp_act:EI001:5:price");

    expect(json).toContain("🗑️ Hapus Bahan Ini");
    expect(json).toContain("v:delit_ask:EI001:5");

    expect(json).toContain("🔙 Kembali ke Daftar Bahan");
    expect(json).toContain("v:exp_items:EI001");
  });
});
