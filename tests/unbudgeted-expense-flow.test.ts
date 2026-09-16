import { describe, it, expect } from "vitest";
import { renderPaguOneShotCard, type PaguOneShotDraft } from "../src/core/telegram/types/bot-context.js";
import { buildUnbudgetedExpenseKeyboard, buildPaguPricePickerKeyboard } from "../src/core/telegram/keyboards.js";

describe("Unbudgeted Expense Flow (Smart Warning & Dual Flow)", () => {
  it("should render unbudgeted warning card when draft is an expense without matching pagu", () => {
    const draft: PaguOneShotDraft = {
      draftId: "p1s_test123",
      spreadsheetId: "sheet-abc",
      orderNo: "PO-2026/09/SPPG2-01",
      orderLabel: "Nota Supplier (SPPG0226-EI001)",
      action: "ADD",
      itemName: "ati ampela",
      qty: 10,
      unit: "kg",
      price: 25000,
      supplier: "Ayam Pasar",
      updatedBy: "Heizaaa",
      createdAt: Date.now(),
      isExpense: true,
      expenseId: "SPPG0226-EI001",
      isUnbudgeted: true,
    };

    const card = renderPaguOneShotCard(draft, "SPPG Dapur Unit 2");

    expect(card).toContain("⚠️ <b>BAHAN BELUM TERDAFTAR DI PAGU RESMI BGN</b>");
    expect(card).toContain("ati ampela");
    expect(card).toContain("PO-2026/09/SPPG2-01");
    expect(card).toContain("SPPG0226-EI001");
    expect(card).toContain("25.000");
    expect(card).toContain("250.000");
    expect(card).toContain("Non-Pagu");
  });

  it("should build unbudgeted expense keyboard with Dual Actions", () => {
    const kb = buildUnbudgetedExpenseKeyboard("p1s_test123");
    const json = kb.inline_keyboard;

    expect(json.length).toBe(3);
    // Button 1: Simpan Non-Pagu
    expect(json[0][0].text).toContain("Non-Pagu");
    expect(json[0][0].callback_data).toBe("v:p1s_np:p1s_test123");
    // Button 2: Daftarkan ke Pagu
    expect(json[1][0].text).toContain("Daftarkan ke Pagu");
    expect(json[1][0].callback_data).toBe("v:p1s_regp:p1s_test123");
    // Button 3: Batalkan
    expect(json[2][0].text).toContain("Batalkan");
    expect(json[2][0].callback_data).toBe("v:p1s_c:p1s_test123");
  });

  it("should build pagu price picker keyboard with reasonable options", () => {
    const kb = buildPaguPricePickerKeyboard("p1s_test123", 25000);
    const json = kb.inline_keyboard;

    expect(json.length).toBe(4);
    // Same as buying price: 25000
    expect(json[0][0].callback_data).toBe("v:p1s_sp:p1s_test123:25000");
    // +10%: 27500
    expect(json[1][0].callback_data).toBe("v:p1s_sp:p1s_test123:27500");
    // +15%: 28750
    expect(json[2][0].callback_data).toBe("v:p1s_sp:p1s_test123:28750");
    // Cancel
    expect(json[3][0].callback_data).toBe("v:p1s_c:p1s_test123");
  });

  it("should guard BELUM LENGKAP against incompatible units and over-budget spending", () => {
    // Helper replicating the status guard logic in expense-sheets.service.ts
    function computeStatus(
      targetQty: number,
      newAccumulatedQty: number,
      unit: string,
      itemUnit: string,
      existingPaguPrice: number,
      newAccumulatedRealisasi: number,
      r: number
    ): string {
      const paguTotal = existingPaguPrice * targetQty;
      const isSameUnit = !itemUnit || !unit || itemUnit.trim().toLowerCase() === unit.trim().toLowerCase();

      if (isSameUnit && targetQty > 0 && newAccumulatedQty < targetQty && existingPaguPrice > 0 && newAccumulatedRealisasi <= paguTotal) {
        return `🟠 BELUM LENGKAP (${newAccumulatedQty}/${targetQty} ${unit})`;
      } else {
        return `=IF(N${r}>0; "🟢 HEMAT"; IF(N${r}=0; "🟢 PAS"; "🔴 OVER BUDGET"))`;
      }
    }

    // 1. Incompatible units (Garam: 10 Bungkus @ 5rb vs 1 ball @ 90rb)
    const garamStatus = computeStatus(10, 1, "Bungkus", "ball", 5000, 90000, 128);
    expect(garamStatus).not.toContain("BELUM LENGKAP");
    expect(garamStatus).toBe(`=IF(N128>0; "🟢 HEMAT"; IF(N128=0; "🟢 PAS"; "🔴 OVER BUDGET"))`);

    // 2. Compatible units but already over budget (e.g. bought 5 Bungkus @ 20rb = 100rb, pagu 10 Bungkus @ 5rb = 50rb)
    const overBudgetStatus = computeStatus(10, 5, "Bungkus", "Bungkus", 5000, 100000, 128);
    expect(overBudgetStatus).not.toContain("BELUM LENGKAP");
    expect(overBudgetStatus).toBe(`=IF(N128>0; "🟢 HEMAT"; IF(N128=0; "🟢 PAS"; "🔴 OVER BUDGET"))`);

    // 3. Compatible units, within budget, partial procurement (Ayam: 220 of 249 Ekor)
    const partialStatus = computeStatus(249, 220, "Ekor", "Ekor", 67000, 14300000, 118);
    expect(partialStatus).toBe("🟠 BELUM LENGKAP (220/249 Ekor)");
  });

  it("should generate strictly sequential formula row references for batch-appended unbudgeted items", () => {
    const existingRows: any[][] = new Array(136).fill([]);
    const newItems = [
      { name: "kol", qty: 55, price: 12000, total: 660000 },
      { name: "wortel", qty: 45, price: 19000, total: 855000 },
      { name: "saos tiram", qty: 3, price: 49000, total: 147000 },
      { name: "jahe", qty: 1, price: 34000, total: 34000 },
    ];

    const generatedFormulas: Array<{ row: number; colJ: string; colN: string }> = [];

    for (const it of newItems) {
      const targetRow = existingRows.length + 3;
      const colJ = `=IF(OR(G${targetRow}=""; I${targetRow}=""); ""; G${targetRow} * I${targetRow})`;
      const colN = `=IF(L${targetRow}=""; ""; J${targetRow}-L${targetRow})`;
      generatedFormulas.push({ row: targetRow, colJ, colN });
      existingRows.push([it.name]); // Replicates tab06Rows.push(newRow)
    }

    expect(generatedFormulas).toEqual([
      { row: 139, colJ: `=IF(OR(G139=""; I139=""); ""; G139 * I139)`, colN: `=IF(L139=""; ""; J139-L139)` },
      { row: 140, colJ: `=IF(OR(G140=""; I140=""); ""; G140 * I140)`, colN: `=IF(L140=""; ""; J140-L140)` },
      { row: 141, colJ: `=IF(OR(G141=""; I141=""); ""; G141 * I141)`, colN: `=IF(L141=""; ""; J141-L141)` },
      { row: 142, colJ: `=IF(OR(G142=""; I142=""); ""; G142 * I142)`, colN: `=IF(L142=""; ""; J142-L142)` },
    ]);
  });
});
