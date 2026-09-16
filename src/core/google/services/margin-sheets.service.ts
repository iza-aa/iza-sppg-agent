import { sheets_v4 } from "googleapis";
import { logger } from "../../utils/logger.js";
import { SHEET_NAMES } from "../recipes/index.js";
import { SheetsClientProvider, parseCurrencyNumber } from "./sheets-client.provider.js";

export interface PaguCandidate {
  rowIndex: number;
  sppg_ref_no: string;
  order_date: string;
  supplier_name: string;
  item_name: string;
  target_qty: number;
  unit: string;
  pagu_price: number;
  pagu_total: number;
  fulfilled_qty: number;
  fulfilled_total: number;
  remaining_qty: number;
  status: string;
}

export function computeRekapMarginStatus(
  rekapRowNum: number,
  targetQty: number,
  unit: string,
  fulfilledQty: number,
  fulfilledTotal: number,
  hasInvoice: boolean
): string {
  if (!hasInvoice || fulfilledTotal <= 0) {
    return `=IF(L${rekapRowNum}=""; "🟡 MENUNGGU INVOICE"; IF(N${rekapRowNum}>0; "🟢 HEMAT"; IF(N${rekapRowNum}=0; "🟢 PAS"; "🔴 OVER BUDGET")))`;
  }

  if (targetQty > 0 && fulfilledQty < targetQty) {
    return `🟠 BELUM LENGKAP (${fulfilledQty}/${targetQty} ${unit || "unit"})`;
  }

  // Procurement complete or surplus
  return `=IF(N${rekapRowNum}>0; "🟢 HEMAT"; IF(N${rekapRowNum}=0; "🟢 PAS"; "🔴 OVER BUDGET"))`;
}

export function extractFulfilledQtyFromRekapRow(
  row: any[],
  isNewLayout = true
): { fulfilledQty: number; fulfilledTotal: number; hasInvoice: boolean } {
  const invoiceTotal = parseCurrencyNumber(isNewLayout ? row[11] : row[9]);
  const invoicePrice = parseCurrencyNumber(isNewLayout ? row[10] : row[8]);
  const statusStr = String((isNewLayout ? (row[14] || row[13]) : row[12]) || "").trim();
  const expId = String((isNewLayout ? row[2] : row[1]) || "").trim();

  const hasInvoice = (invoiceTotal > 0) || (expId !== "" && expId !== "-");

  let fulfilledQty = 0;
  const belumMatch = statusStr.match(/BELUM LENGKAP \((\d+(?:\.\d+)?)\//i);
  if (belumMatch) {
    fulfilledQty = parseFloat(belumMatch[1]) || 0;
  } else if (invoiceTotal > 0 && invoicePrice > 0) {
    fulfilledQty = Math.round(invoiceTotal / invoicePrice);
  } else if (hasInvoice && invoiceTotal > 0) {
    fulfilledQty = parseCurrencyNumber(isNewLayout ? row[6] : row[4]);
  }

  return { fulfilledQty, fulfilledTotal: invoiceTotal, hasInvoice };
}

export class MarginSheetsService {
  constructor(
    private clientProvider: SheetsClientProvider,
    private ensureStructureFn: (spreadsheetId: string) => Promise<void>
  ) {}

  private async getClient(): Promise<sheets_v4.Sheets> {
    return this.clientProvider.getClient();
  }

  private async ensure5TabStructure(spreadsheetId: string): Promise<void> {
    return this.ensureStructureFn(spreadsheetId);
  }

  async getPaguCandidatesForCommodity(
    spreadsheetId: string,
    itemName: string
  ): Promise<PaguCandidate[]> {
    if (!itemName) return [];
    await this.ensure5TabStructure(spreadsheetId);
    const client = await this.getClient();

    try {
      const res = await client.spreadsheets.values.get({
        spreadsheetId,
        range: `'${SHEET_NAMES.PERBANDINGAN_MARGIN}'!A3:O`,
      });
      const rows = res.data?.values || [];
      const cleanItem = itemName.toLowerCase().replace(/[^a-z0-9]/g, "");
      const candidates: PaguCandidate[] = [];

      for (let rIdx = 0; rIdx < rows.length; rIdx++) {
        const row = rows[rIdx];
        if (!row) continue;
        const rawItem = String(row[5] || row[3] || "");
        if (!rawItem) continue;
        const rowItem = rawItem.toLowerCase().replace(/[^a-z0-9]/g, "");
        if (!rowItem.includes(cleanItem) && !cleanItem.includes(rowItem)) continue;

        const isNewLayout = row.length >= 14 || (row[1] && String(row[1]).startsWith("SPPG"));
        const targetQty = parseCurrencyNumber(isNewLayout ? row[6] : row[4]);
        const unit = String((isNewLayout ? row[7] : row[5]) || "").trim();
        const paguPrice = parseCurrencyNumber(isNewLayout ? row[8] : row[6]);
        const paguTotal = parseCurrencyNumber(isNewLayout ? row[9] : row[7]);
        const invoicePrice = parseCurrencyNumber(isNewLayout ? row[10] : row[8]);
        const fulfilledTotal = parseCurrencyNumber(isNewLayout ? row[11] : row[9]);
        const status = String((row.length >= 15 ? row[14] : (isNewLayout ? row[13] : row[12])) || "").trim();

        // Extract already fulfilled quantity
        let fulfilledQty = 0;
        const m = status.match(/BELUM LENGKAP \((\d+(?:\.\d+)?)\//i);
        if (m) {
          fulfilledQty = parseFloat(m[1]) || 0;
        } else if (status.includes("MENUNGGU INVOICE") || !fulfilledTotal) {
          fulfilledQty = 0;
        } else if (invoicePrice > 0) {
          fulfilledQty = Math.round(fulfilledTotal / invoicePrice);
        }

        const remainingQty = targetQty > 0 ? Math.max(0, targetQty - fulfilledQty) : 0;
        const isAlreadyComplete =
          (status.includes("HEMAT") || status.includes("PAS") || status.includes("OVER BUDGET")) &&
          !m &&
          targetQty > 0 &&
          fulfilledQty >= targetQty;

        if (!isAlreadyComplete) {
          candidates.push({
            rowIndex: rIdx + 3,
            sppg_ref_no: String(row[0] || "").trim(),
            order_date: String((isNewLayout ? row[3] : row[1]) || "").trim(),
            supplier_name: String((isNewLayout ? row[4] : row[2]) || "").trim(),
            item_name: rawItem.trim(),
            target_qty: targetQty,
            unit,
            pagu_price: paguPrice,
            pagu_total: paguTotal,
            fulfilled_qty: fulfilledQty,
            fulfilled_total: fulfilledTotal,
            remaining_qty: remainingQty,
            status,
          });
        }
      }

      return candidates;
    } catch (err: any) {
      logger.warn({ err: err?.message || err }, "Error searching Pagu candidates in 06_PERBANDINGAN_MARGIN");
      return [];
    }
  }

  /**
   * Cascades direct Google Sheets cell edit from 03_RINCIAN_PENDAPATAN to 06_PERBANDINGAN_MARGIN
   * Used by DeltaSyncDaemon when someone edits directly in Google Sheets.
   */
  async cascadePaguRincianChangeToRekapMargin(
    spreadsheetId: string,
    orderNo: string,
    origItemName: string,
    colIndex: number,
    newValue: any
  ): Promise<boolean> {
    const client = await this.getClient();
    try {
      const rekapRes = await client.spreadsheets.values.get({
        spreadsheetId,
        range: `'${SHEET_NAMES.PERBANDINGAN_MARGIN}'!A3:O`,
      });
      const rekapRows = rekapRes.data.values || [];
      const cleanOrder = orderNo.trim();
      const cleanOrigName = origItemName.toLowerCase().trim();

      // Column mapping from Tab 03 (colIndex 0-based) to Tab 06 (letter)
      // Tab 03:
      // colIndex 3 (Col D Tab 03: Uraian Bahan)    -> Col F Tab 06
      // colIndex 4 (Col E Tab 03: Target Supplier) -> Col E Tab 06
      // colIndex 5 (Col F Tab 03: Kuantitas)       -> Col G Tab 06
      // colIndex 6 (Col G Tab 03: Satuan)          -> Col H Tab 06
      // colIndex 7 (Col H Tab 03: Harga Pagu)      -> Col I Tab 06
      let targetColLetter = "";
      if (colIndex === 3) targetColLetter = "F";
      else if (colIndex === 4) targetColLetter = "E";
      else if (colIndex === 5) targetColLetter = "G";
      else if (colIndex === 6) targetColLetter = "H";
      else if (colIndex === 7) targetColLetter = "I";
      else return false;

      for (let idx = 0; idx < rekapRows.length; idx++) {
        const r = rekapRows[idx];
        const rOrderNo = String(r[0] || "").trim();
        const rTrxId = String(r[1] || "").trim();
        const rItem = String(r[5] || r[3] || "").toLowerCase().trim();

        const orderMatches =
          !cleanOrder ||
          cleanOrder === "-" ||
          rOrderNo.toLowerCase() === cleanOrder.toLowerCase() ||
          rTrxId.toLowerCase() === cleanOrder.toLowerCase();

        const itemMatches =
          rItem === cleanOrigName || cleanOrigName.includes(rItem) || rItem.includes(cleanOrigName);

        if (orderMatches && itemMatches) {
          const rekapRowNum = idx + 3;
          const batchUpdates: { range: string; values: any[][] }[] = [
            {
              range: `'${SHEET_NAMES.PERBANDINGAN_MARGIN}'!${targetColLetter}${rekapRowNum}`,
              values: [[newValue]],
            },
          ];

          // If Qty (Col G) or Satuan (Col H) or Price (Col I) or Item Name (Col F) changed, also re-evaluate Col O (Status)
          if (targetColLetter === "G" || targetColLetter === "H" || targetColLetter === "I") {
            const targetQty = targetColLetter === "G" ? parseCurrencyNumber(newValue) : parseCurrencyNumber(r[6]);
            const unit = targetColLetter === "H" ? String(newValue).trim() : String(r[7] || "").trim();
            const { fulfilledQty, fulfilledTotal, hasInvoice } = extractFulfilledQtyFromRekapRow(r, true);
            const statusVal = computeRekapMarginStatus(
              rekapRowNum,
              targetQty,
              unit,
              fulfilledQty,
              fulfilledTotal,
              hasInvoice
            );
            batchUpdates.push({
              range: `'${SHEET_NAMES.PERBANDINGAN_MARGIN}'!O${rekapRowNum}`,
              values: [[statusVal]],
            });
          }

          await client.spreadsheets.values.batchUpdate({
            spreadsheetId,
            requestBody: {
              valueInputOption: "USER_ENTERED",
              data: batchUpdates,
            },
          });
          logger.info(
            { orderNo, origItemName, targetColLetter, rekapRowNum, newValue },
            "Cascade-synced direct edit from Tab 03 to Tab 06 and recomputed status"
          );
          return true;
        }
      }
      return false;
    } catch (err: any) {
      logger.warn({ err: err?.message, orderNo, origItemName }, "Error in cascadePaguRincianChangeToRekapMargin");
      return false;
    }
  }

  /**
   * Scans Tab 06_MARGIN and automatically reconciles/fixes any stale or inconsistent status values
   * (e.g. where fulfilledQty >= targetQty but status is still BELUM LENGKAP, or where targetQty ratio is outdated).
   */
  async reconcileRekapMarginStatuses(
    spreadsheetId: string
  ): Promise<{ fixedCount: number; details: string[] }> {
    const client = await this.getClient();
    const details: string[] = [];
    try {
      const res = await client.spreadsheets.values.get({
        spreadsheetId,
        range: `'${SHEET_NAMES.PERBANDINGAN_MARGIN}'!A3:O`,
      });
      const rows = res.data.values || [];
      const batchUpdates: { range: string; values: any[][] }[] = [];

      for (let idx = 0; idx < rows.length; idx++) {
        const row = rows[idx];
        const rowNum = idx + 3; // 1-based
        const itemName = String(row[5] || "").trim();
        const targetQty = parseCurrencyNumber(row[6]);
        const unit = String(row[7] || "").trim();
        const currentStatus = String(row[14] || "").trim();

        const { fulfilledQty, fulfilledTotal, hasInvoice } = extractFulfilledQtyFromRekapRow(row, true);
        const expectedStatus = computeRekapMarginStatus(
          rowNum,
          targetQty,
          unit,
          fulfilledQty,
          fulfilledTotal,
          hasInvoice
        );

        // Check if current status needs updating
        let needsUpdate = false;
        if (expectedStatus.startsWith("=") && currentStatus.includes("BELUM LENGKAP")) {
          // It was marked BELUM LENGKAP but is actually complete!
          needsUpdate = true;
          details.push(`Row ${rowNum} (${itemName}): '${currentStatus}' -> formula '${expectedStatus}'`);
        } else if (expectedStatus.startsWith("🟠 BELUM LENGKAP")) {
          if (currentStatus !== expectedStatus) {
            needsUpdate = true;
            details.push(`Row ${rowNum} (${itemName}): '${currentStatus}' -> '${expectedStatus}'`);
          }
        } else if (!hasInvoice && currentStatus && !currentStatus.includes("MENUNGGU INVOICE") && !currentStatus.startsWith("=")) {
          needsUpdate = true;
          details.push(`Row ${rowNum} (${itemName}): reset to waiting invoice`);
        }

        if (needsUpdate) {
          batchUpdates.push({
            range: `'${SHEET_NAMES.PERBANDINGAN_MARGIN}'!O${rowNum}`,
            values: [[expectedStatus]],
          });
        }
      }

      if (batchUpdates.length > 0) {
        await client.spreadsheets.values.batchUpdate({
          spreadsheetId,
          requestBody: {
            valueInputOption: "USER_ENTERED",
            data: batchUpdates,
          },
        });
        logger.info({ spreadsheetId, fixedCount: batchUpdates.length }, "Reconciled Tab 06 statuses successfully");
      }

      return { fixedCount: batchUpdates.length, details };
    } catch (err: any) {
      logger.warn({ err: err?.message, spreadsheetId }, "Error reconciling Tab 06 statuses");
      return { fixedCount: 0, details };
    }
  }

  /**
   * Cascades direct Google Sheets cell edit from 05_RINCIAN_PENGELUARAN to 06_PERBANDINGAN_MARGIN
   * Used by DeltaSyncDaemon when someone edits directly in Google Sheets.
   */
  async cascadeRincianPengeluaranChangeToRekapMargin(
    spreadsheetId: string,
    orderNo: string,
    origItemName: string,
    colIndex: number,
    newValue: any
  ): Promise<boolean> {
    // Column mapping from Tab 05 (colIndex 0-based) to Tab 06 (letter)
    // Tab 05:
    // colIndex 8 (Col I Tab 05: Harga Satuan Invoice)        -> Col K Tab 06
    // colIndex 9 (Col J Tab 05: Total Belanja)               -> Col L Tab 06
    // NOTE: We NEVER overwrite Col E (Supplier) or Col F (Uraian Bahan) in Tab 06
    // because they are strictly Pagu definitions from Tab 03, not expense items.
    let targetColLetter = "";
    if (colIndex === 8) targetColLetter = "K";
    else if (colIndex === 9) targetColLetter = "L";
    else return false;

    const client = await this.getClient();
    try {
      const rekapRes = await client.spreadsheets.values.get({
        spreadsheetId,
        range: `'${SHEET_NAMES.PERBANDINGAN_MARGIN}'!A3:L`,
      });
      const rekapRows = rekapRes.data.values || [];
      const cleanOrder = orderNo.trim();
      const cleanOrigName = origItemName.toLowerCase().trim();

      for (let idx = 0; idx < rekapRows.length; idx++) {
        const r = rekapRows[idx];
        const rOrder = String(r[0] || "").trim();
        const rItem = String(r[5] || r[3] || "").toLowerCase().trim();

        if (
          (!cleanOrder || cleanOrder === "-" || rOrder === cleanOrder) &&
          (rItem === cleanOrigName || cleanOrigName.includes(rItem) || rItem.includes(cleanOrigName))
        ) {
          const rekapRowNum = idx + 3;
          await client.spreadsheets.values.update({
            spreadsheetId,
            range: `'${SHEET_NAMES.PERBANDINGAN_MARGIN}'!${targetColLetter}${rekapRowNum}`,
            valueInputOption: "USER_ENTERED",
            requestBody: { values: [[newValue]] },
          });

          // Also update status formula if Total Belanja (Col L) changed
          if (targetColLetter === "L") {
            const numVal = parseCurrencyNumber(newValue);
            const statusFormula =
              numVal <= 0
                ? "🟡 MENUNGGU INVOICE"
                : `=IF(L${rekapRowNum}=""; "🟡 MENUNGGU INVOICE"; IF(N${rekapRowNum}>0; "🟢 HEMAT"; IF(N${rekapRowNum}=0; "🟢 PAS"; "🔴 OVER BUDGET")))`;
            await client.spreadsheets.values.update({
              spreadsheetId,
              range: `'${SHEET_NAMES.PERBANDINGAN_MARGIN}'!O${rekapRowNum}`,
              valueInputOption: "USER_ENTERED",
              requestBody: { values: [[statusFormula]] },
            });
          }
          logger.info(
            { orderNo, origItemName, targetColLetter, rekapRowNum, newValue },
            "Cascade-synced direct edit from Tab 05 to Tab 06"
          );
          return true;
        }
      }
      return false;
    } catch (err: any) {
      logger.warn({ err: err?.message, orderNo, origItemName }, "Error in cascadeRincianPengeluaranChangeToRekapMargin");
      return false;
    }
  }

}
