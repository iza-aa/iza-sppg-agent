import { sheets_v4 } from "googleapis";
import { env } from "../../../config/env.js";
import { logger } from "../../utils/logger.js";
import { SppgOrder } from "../../ai/schemas/sppg-order.schema.js";
import { SHEET_NAMES, SHEET_IDS } from "../recipes/index.js";
import { getSupabaseClient } from "../../db/supabase.js";
import { SheetsClientProvider, parseCurrencyNumber } from "./sheets-client.provider.js";
import { MasterSyncService, MasterAuditLogEntry } from "./master-sync.service.js";
import { getWibTimestamp, getWibShortTimestamp, formatWibDisplay } from "../../utils/date-time.js";
import { formatRupiah } from "../../telegram/formatter.js";
import { cleanOrderNo } from "../../document-parser/image.parser.js";
import { computeRekapMarginStatus, extractFulfilledQtyFromRekapRow } from "./margin-sheets.service.js";

export interface PaguOrderSummary {
  orderNo: string;
  transactionId?: string;
  orderDate: string;
  itemCount: string;
  totalAmount: number;
  link?: string;
  notes?: string;
}

export interface PaguRincianItem {
  orderNo: string;
  transactionId: string;
  itemIndex: number;
  rowIndex: number;
  supplier: string;
  itemName: string;
  qty: number;
  unit: string;
  price: number;
  totalAmount: number;
  notes?: string;
}

export interface FindPaguItemResult {
  order: PaguOrderSummary | null;
  foundItem: PaguRincianItem | null;
  allItemsInOrder: PaguRincianItem[];
  matchingItems: PaguRincianItem[];
  availableOrders: PaguOrderSummary[];
}

export class PaguSheetsService {
  constructor(
    private clientProvider: SheetsClientProvider,
    private masterSyncService: MasterSyncService,
    private ensureStructureFn: (spreadsheetId: string) => Promise<void>,
    private fetchOrders?: (spreadsheetId: string) => Promise<PaguOrderSummary[]>,
    private fetchOrderItems?: (spreadsheetId: string, orderNo: string) => Promise<PaguRincianItem[]>
  ) {}

  private async getClient(): Promise<sheets_v4.Sheets> {
    return this.clientProvider.getClient();
  }

  private async ensure5TabStructure(spreadsheetId: string): Promise<void> {
    return this.ensureStructureFn(spreadsheetId);
  }

  private getUnitCodeFromSpreadsheetId(spreadsheetId: string): string {
    return this.clientProvider.getUnitCodeFromSpreadsheetId(spreadsheetId);
  }

  private getUnitNameFromSpreadsheetId(spreadsheetId: string): string {
    return this.clientProvider.getUnitNameFromSpreadsheetId(spreadsheetId);
  }

  private generateTransactionId(unitCode: string, dateIso: string, counter: number, type: "income" | "expense"): string {
    return this.clientProvider.generateTransactionId(unitCode, dateIso, counter, type);
  }

  private async appendRowsSafely(spreadsheetId: string, sheetName: string, rows: (string | number)[][]): Promise<number> {
    return this.clientProvider.appendRowsSafely(spreadsheetId, sheetName, rows);
  }

  private async updateCellSafely(spreadsheetId: string, range: string, value: any): Promise<void> {
    return this.clientProvider.updateCellSafely(spreadsheetId, range, value);
  }

  private async recordToMasterConsolidated(rows: any[][]): Promise<void> {
    return this.masterSyncService.recordToMasterConsolidated(rows);
  }

  private async appendMasterAuditLogsBatch(entries: any[]): Promise<void> {
    return this.masterSyncService.appendMasterAuditLogsBatch(entries);
  }

  async recordSppgOrder(
    spreadsheetId: string,
    order: SppgOrder,
    driveLink?: string,
    rawCaption?: string,
    picName?: string
  ): Promise<void> {
    await this.ensure5TabStructure(spreadsheetId);
    const client = await this.getClient();

    order.order_no = cleanOrderNo(order.order_no);

    const unitCode = this.getUnitCodeFromSpreadsheetId(spreadsheetId);

    // Count existing rows in 02_PAGU_PENERIMAAN for ID generation
    const colA = await client.spreadsheets.values
      .get({
        spreadsheetId,
        range: `'${SHEET_NAMES.PAGU_PENERIMAAN}'!A:A`,
      })
      .catch(() => ({ data: { values: null } }));
    const existingCount = (colA.data?.values || []).length;
    const counter = Math.max(existingCount, 1);
    const orderId = this.generateTransactionId(unitCode, order.order_date, counter, "income");

    const uniqueSuppliers = new Set(order.items.map((i) => i.supplier_target).filter(Boolean));
    const supplierCountStr = `${uniqueSuppliers.size || 1} Supplier`;
    const driveLinkFormula = driveLink ? `=HYPERLINK("${driveLink}"; "Lihat Dokumen")` : "-";
    const ringkasanRowIdx = Math.max(existingCount + 1, 2);

    const wibTimestamp = getWibTimestamp();
    const hasDriveLink = Boolean(driveLink && driveLink !== "-" && driveLink.trim() !== "");
    const rawInput = (rawCaption || order.notes || "").trim();
    const isPdf = Boolean(
      (order as any).mime_type === "application/pdf" ||
      (order as any).file_name?.toLowerCase?.().endsWith(".pdf") ||
      (driveLink && driveLink.toLowerCase().includes(".pdf"))
    );

    let keteranganPagu = "-";
    if (isPdf) {
      const fName = (order as any).file_name || "";
      keteranganPagu = fName ? `[Dokumen PDF] ${fName}` : "[Dokumen PDF]";
    } else if (hasDriveLink) {
      if (rawInput && !rawInput.startsWith("http") && rawInput !== "-") {
        keteranganPagu = `[Foto Nota] "${rawInput}"`;
      } else {
        keteranganPagu = "[Foto Nota]";
      }
    } else if (rawInput && rawInput !== "-") {
      if (rawInput.startsWith("[Chat]") || rawInput.startsWith("[Foto Nota]") || rawInput.startsWith("[Dokumen PDF]")) {
        keteranganPagu = rawInput;
      } else if (rawInput.startsWith("http")) {
        keteranganPagu = "[Foto Nota]";
      } else {
        keteranganPagu = `[Chat] ${rawInput}`;
      }
    }

    // 1. Row for 02_PENDAPATAN (10 columns, Mazhab Eksekutif)
    const ringkasanRow = [
      order.order_no,                                             // A: No SPPG Ref
      orderId,                                                    // B: ID Pendapatan
      order.order_date,                                           // C: Tanggal
      `=COUNTIF('${SHEET_NAMES.RINCIAN_PENDAPATAN}'!$B:$B; B${ringkasanRowIdx}) & " Item"`, // D: Jumlah Bahan
      supplierCountStr,                                           // E: Target Supplier
      `=SUMIF('${SHEET_NAMES.RINCIAN_PENDAPATAN}'!$B:$B; B${ringkasanRowIdx}; '${SHEET_NAMES.RINCIAN_PENDAPATAN}'!$I:$I)`, // F: Total Pendapatan
      driveLinkFormula,                                           // G: Link Bukti Dokumen
      order.signed_by || picName || "Kepala SPPG",               // H: Penanggung Jawab
      wibTimestamp,                                               // I: Waktu Input
      keteranganPagu,                                             // J: Keterangan
    ];

    // Query 03_RINCIAN_PENDAPATAN count for row index calculation
    const rincianColA = await client.spreadsheets.values
      .get({
        spreadsheetId,
        range: `'${SHEET_NAMES.RINCIAN_PENDAPATAN}'!A:A`,
      })
      .catch(() => ({ data: { values: null } }));
    const rincianExistingCount = (rincianColA.data?.values || []).length;
    const rincianStartRow = Math.max(rincianExistingCount + 1, 2);

    // 2. Rows for 03_RINCIAN_PENDAPATAN (12 columns, Mazhab Eksekutif)
    const rincianRows = order.items.map((item, idx) => {
      const r = rincianStartRow + idx;
      return [
        order.order_no,                                           // A: No SPPG Ref
        orderId,                                                  // B: ID Pendapatan
        idx + 1,                                                  // C: No Urut
        item.item_name,                                           // D: Uraian Bahan
        item.supplier_target || "Lainnya",                        // E: Target Supplier
        item.qty,                                                 // F: Kuantitas
        item.unit,                                                // G: Satuan
        item.price,                                               // H: Harga Satuan
        `=IF(OR(F${r}=""; H${r}=""); ""; F${r} * H${r})`,        // I: Total Pagu
        (order as any).pic || picName || "Pengguna",              // J: Pengguna
        wibTimestamp,                                             // K: Waktu Input
        (item as any).specifications || "-",                      // L: Keterangan (no junk default)
      ];
    });

    // 3. Rows for 06_PERBANDINGAN_MARGIN (Template awal pencocokan dengan status MENUNGGU INVOICE)
    const rekapColA = await client.spreadsheets.values
      .get({
        spreadsheetId,
        range: `'${SHEET_NAMES.PERBANDINGAN_MARGIN}'!A:A`,
      })
      .catch(() => ({ data: { values: null } }));
    const rekapExistingCount = (rekapColA.data?.values || []).length;
    const rekapStartRow = Math.max(rekapExistingCount + 1, 3);

    const rekapRows = order.items.map((item, idx) => {
      const r = rekapStartRow + idx;
      return [
        order.order_no,                                           // A: No SPPG Ref
        orderId,                                                  // B: ID Pendapatan
        "-",                                                      // C: ID Pengeluaran
        order.order_date,                                         // D: Tanggal
        item.supplier_target || "Lainnya",                        // E: Nama Supplier
        item.item_name,                                           // F: Uraian Bahan
        item.qty,                                                 // G: Kuantitas
        item.unit,                                                // H: Satuan
        item.price,                                               // I: Harga Pendapatan
        `=IF(OR(G${r}=""; I${r}=""); ""; G${r} * I${r})`,         // J: Total Pendapatan
        "",                                                       // K: Harga Invoice
        "",                                                       // L: Total Realisasi
        `=IF(OR(I${r}=""; K${r}=""); ""; (I${r}-K${r})/I${r})`,   // M: Presentasi
        `=IF(L${r}=""; ""; J${r}-L${r})`,                         // N: Margin Bersih (Rp)
        `=IF(L${r}=""; "🟡 MENUNGGU INVOICE"; IF(N${r}>0; "🟢 HEMAT"; IF(N${r}=0; "🟢 PAS"; "🔴 OVER BUDGET")))`, // O: Status
      ];
    });

    // Write to all 3 tabs
    await this.appendRowsSafely(spreadsheetId, SHEET_NAMES.PAGU_PENERIMAAN, [ringkasanRow]);
    await this.appendRowsSafely(spreadsheetId, SHEET_NAMES.RINCIAN_PENDAPATAN, rincianRows);
    await this.appendRowsSafely(spreadsheetId, SHEET_NAMES.PERBANDINGAN_MARGIN, rekapRows);

    // Forward to Master Dashboard if different spreadsheet
    if (env.GOOGLE_SHEET_ID_MASTER && spreadsheetId !== env.GOOGLE_SHEET_ID_MASTER) {
      const unitName = this.getUnitNameFromSpreadsheetId(spreadsheetId);
      const masterRow = [
        orderId,
        order.order_date,
        unitName,
        "PENDAPATAN",
        order.order_no,
        "Pemerintah / BGN",
        `Pagu Anggaran (${order.items.length} Item Bahan)`,
        order.total_amount,
        driveLinkFormula,
        order.signed_by || picName || "Admin SPPG",
        "LENGKAP",
      ];
      this.recordToMasterConsolidated([masterRow]).catch((err) => {
        logger.warn({ err: err?.message || err }, "Failed forwarding order to Master Dashboard");
      });
    }
  }

  /**
   * Records Supplier Expense Receipt (Pengeluaran Riil) in 04_PENGELUARAN_SUPPLIER
   * and automatically matches item prices in 05_REKAP_MARGIN
   */

  async getPaguOrders(spreadsheetId: string): Promise<PaguOrderSummary[]> {
    await this.ensure5TabStructure(spreadsheetId);
    const client = await this.getClient();
    try {
      const res = await client.spreadsheets.values.get({
        spreadsheetId,
        range: `'${SHEET_NAMES.PAGU_RINGKASAN}'!A2:K`,
      });
      const rows = res.data.values || [];
      const orders: PaguOrderSummary[] = [];
      for (const row of rows) {
        const orderNo = String(row[0] || "").trim();
        if (!orderNo || orderNo.startsWith("#") || orderNo.toLowerCase().includes("total")) continue;
        const colC = String(row[2] || "").trim();
        const colD = String(row[3] || "").trim();
        const isColCDate = /^\d{4}-\d{2}-\d{2}/.test(colC) || /^\d{2}\/\d{2}\/\d{4}/.test(colC);
        const isColDDate = /^\d{4}-\d{2}-\d{2}/.test(colD) || /^\d{2}\/\d{2}\/\d{4}/.test(colD);
        const orderDate = isColCDate ? colC : (isColDDate ? colD : (colC || "-"));

        const amtColG = parseCurrencyNumber(row[6]);
        const amtColF = parseCurrencyNumber(row[5]);
        const totalAmount = amtColG > 0 ? amtColG : (amtColF > 0 && !String(row[5] || "").toLowerCase().includes("supplier") ? amtColF : 0);

        orders.push({
          orderNo,
          transactionId: String(row[1] || "").trim(),
          orderDate,
          itemCount: isColCDate ? colD : (String(row[4] || row[3] || "").trim() || "-"),
          totalAmount,
          link: String(row[7] || row[6] || "").trim(),
          notes: String(row[9] || row[8] || row[7] || "").trim(),
        });
      }
      return orders;
    } catch (err: any) {
      logger.error({ err: err?.message, spreadsheetId }, "Failed to get Pagu orders list");
      return [];
    }
  }

  /**
   * Retrieves all detail ingredient items for a specific Pagu Order from 03_PAGU_RINCIAN
   */
  async getPaguOrderItems(spreadsheetId: string, orderNo: string): Promise<PaguRincianItem[]> {
    await this.ensure5TabStructure(spreadsheetId);
    const client = await this.getClient();
    try {
      const res = await client.spreadsheets.values.get({
        spreadsheetId,
        range: `'${SHEET_NAMES.PAGU_RINCIAN}'!A2:K`,
      });
      const rows = res.data.values || [];
      const items: PaguRincianItem[] = [];
      const cleanOrderNo = orderNo.trim();

      for (let idx = 0; idx < rows.length; idx++) {
        const row = rows[idx];
        const rowOrderNo = String(row[0] || "").trim();
        if (rowOrderNo === cleanOrderNo) {
          const qty = parseCurrencyNumber(row[5]);
          const price = parseCurrencyNumber(row[7]);
          const totalAmount = parseCurrencyNumber(row[8]) || qty * price;
          items.push({
            orderNo: rowOrderNo,
            transactionId: String(row[1] || "").trim(),
            itemIndex: parseInt(String(row[2] || "0"), 10) || items.length + 1,
            rowIndex: idx + 2, // header is row 1
            supplier: String(row[4] || "").trim(),
            itemName: String(row[3] || "").trim(),
            qty,
            unit: String(row[6] || "").trim(),
            price,
            totalAmount,
            notes: String(row[9] || "").trim(),
          });
        }
      }
      return items;
    } catch (err: any) {
      logger.error({ err: err?.message, spreadsheetId, orderNo }, "Failed to get Pagu order items");
      return [];
    }
  }

  /**
   * Retrieves a single Pagu item by row index from 03_PAGU_RINCIAN
   */
  async getPaguItemByRow(spreadsheetId: string, itemRowIndex: number): Promise<PaguRincianItem | null> {
    await this.ensure5TabStructure(spreadsheetId);
    const client = await this.getClient();
    try {
      const res = await client.spreadsheets.values.get({
        spreadsheetId,
        range: `'${SHEET_NAMES.PAGU_RINCIAN}'!A${itemRowIndex}:K${itemRowIndex}`,
      });
      const row = res.data.values?.[0];
      if (!row || !row[0]) return null;

      const qty = parseCurrencyNumber(row[5]);
      const price = parseCurrencyNumber(row[7]);
      const totalAmount = parseCurrencyNumber(row[8]) || qty * price;

      return {
        orderNo: String(row[0] || "").trim(),
        transactionId: String(row[1] || "").trim(),
        itemIndex: parseInt(String(row[2] || "0"), 10) || 1,
        rowIndex: itemRowIndex,
        supplier: String(row[4] || "").trim(),
        itemName: String(row[3] || "").trim(),
        qty,
        unit: String(row[6] || "").trim(),
        price,
        totalAmount,
        notes: String(row[9] || "").trim(),
      };
    } catch (err: any) {
      logger.error({ err: err?.message, spreadsheetId, itemRowIndex }, "Failed to get Pagu item by row");
      return null;
    }
  }

  /**
   * Updates an item's details in 03_PAGU_RINCIAN and cascades the update to 05_REKAP_MARGIN
   */
  async updatePaguItemDetail(
    spreadsheetId: string,
    orderNo: string,
    itemRowIndex: number,
    updates: {
      qty?: number;
      price?: number;
      supplier?: string;
      itemName?: string;
      unit?: string;
    },
    updatedBy = "Admin"
  ): Promise<{ success: boolean; message: string; updatedItem?: PaguRincianItem }> {
    const currentItem = await this.getPaguItemByRow(spreadsheetId, itemRowIndex);
    if (!currentItem) {
      return { success: false, message: `Baris rincian bahan #${itemRowIndex} tidak ditemukan di Tab 03.` };
    }

    if (currentItem.orderNo !== orderNo.trim()) {
      return { success: false, message: `Nomor PO tidak cocok dengan data di baris #${itemRowIndex}.` };
    }

    const client = await this.getClient();

    try {
      const batchUpdates: { range: string; values: any[][] }[] = [];
      const origItemName = currentItem.itemName;

      // 1. Prepare updates for 03_RINCIAN_PENDAPATAN
      if (updates.itemName !== undefined) {
        batchUpdates.push({
          range: `'${SHEET_NAMES.PAGU_RINCIAN}'!D${itemRowIndex}`,
          values: [[updates.itemName]],
        });
      }
      if (updates.supplier !== undefined) {
        batchUpdates.push({
          range: `'${SHEET_NAMES.PAGU_RINCIAN}'!E${itemRowIndex}`,
          values: [[updates.supplier]],
        });
      }
      if (updates.qty !== undefined) {
        batchUpdates.push({
          range: `'${SHEET_NAMES.PAGU_RINCIAN}'!F${itemRowIndex}`,
          values: [[updates.qty]],
        });
      }
      if (updates.unit !== undefined) {
        batchUpdates.push({
          range: `'${SHEET_NAMES.PAGU_RINCIAN}'!G${itemRowIndex}`,
          values: [[updates.unit]],
        });
      }
      if (updates.price !== undefined) {
        batchUpdates.push({
          range: `'${SHEET_NAMES.PAGU_RINCIAN}'!H${itemRowIndex}`,
          values: [[updates.price]],
        });
      }

      // Format and record Edit History directly on Col J (Keterangan)
      const edits: string[] = [];
      if (updates.itemName !== undefined && updates.itemName !== currentItem.itemName) {
        edits.push(`Uraian: ${currentItem.itemName} -> ${updates.itemName}`);
      }
      if (updates.supplier !== undefined && updates.supplier !== currentItem.supplier) {
        edits.push(`Supplier: ${currentItem.supplier} -> ${updates.supplier}`);
      }
      if (updates.qty !== undefined && updates.qty !== currentItem.qty) {
        edits.push(`Qty: ${currentItem.qty} -> ${updates.qty}`);
      }
      if (updates.unit !== undefined && updates.unit !== currentItem.unit) {
        edits.push(`Satuan: ${currentItem.unit} -> ${updates.unit}`);
      }
      if (updates.price !== undefined && updates.price !== currentItem.price) {
        edits.push(`Harga: ${currentItem.price} -> ${updates.price}`);
      }

      if (edits.length > 0) {
        const shortTime = getWibShortTimestamp();
        const editLine = `[Edit ${shortTime}] ${edits.join(", ")} (oleh ${updatedBy})`;
        const existingNotes = currentItem.notes && currentItem.notes !== "-" ? currentItem.notes : "";
        const newNotes = existingNotes ? `${existingNotes}\n${editLine}` : editLine;
        batchUpdates.push({
          range: `'${SHEET_NAMES.PAGU_RINCIAN}'!J${itemRowIndex}`,
          values: [[newNotes]],
        });

        // Also append edit note to Tab 02 Col J (Keterangan) for this orderNo
        try {
          const tab02Res = await client.spreadsheets.values.get({
            spreadsheetId,
            range: `'${SHEET_NAMES.PAGU_RINGKASAN}'!A:J`,
          });
          const tab02Rows = tab02Res.data.values || [];
          for (let i = 1; i < tab02Rows.length; i++) {
            if (String(tab02Rows[i][0] || "").trim() === orderNo.trim()) {
              const tab02RowIdx = i + 1;
              const existingTab02Notes = String(tab02Rows[i][9] || "").trim();
              const tab02EditLine = `[Edit ${shortTime}] ${origItemName}: ${edits.join(", ")} (oleh ${updatedBy})`;
              const newTab02Notes = (existingTab02Notes && existingTab02Notes !== "-")
                ? `${existingTab02Notes}\n${tab02EditLine}`
                : tab02EditLine;
              await client.spreadsheets.values.update({
                spreadsheetId,
                range: `'${SHEET_NAMES.PAGU_RINGKASAN}'!J${tab02RowIdx}`,
                valueInputOption: "USER_ENTERED",
                requestBody: { values: [[newTab02Notes]] },
              });
              break;
            }
          }
        } catch (err: any) {
          logger.warn({ err: err?.message }, "Non-critical: could not cascade edit note to Tab 02 Col J");
        }
      }

      // Execute Tab 03 updates
      if (batchUpdates.length > 0) {
        await client.spreadsheets.values.batchUpdate({
          spreadsheetId,
          requestBody: {
            valueInputOption: "USER_ENTERED",
            data: batchUpdates,
          },
        });
      }

      // 2. Cascade updates to Tab 06 (06_MARGIN)
      try {
        const rekapRes = await client.spreadsheets.values.get({
          spreadsheetId,
          range: `'${SHEET_NAMES.PERBANDINGAN_MARGIN}'!A3:O`,
        });
        const rekapRows = rekapRes.data.values || [];
        const cleanOrder = orderNo.trim();
        const cleanOrigName = origItemName.toLowerCase().trim();
        const cleanItemName = (updates.itemName || origItemName).toLowerCase().trim();
        const rekapBatchUpdates: { range: string; values: any[][] }[] = [];

        for (let idx = 0; idx < rekapRows.length; idx++) {
          const r = rekapRows[idx];
          const rOrderNo = String(r[0] || "").trim(); // Col A: No SPPG Ref
          const rTrxId = String(r[1] || "").trim();   // Col B: ID Pendapatan
          const rItem = String(r[5] || "").toLowerCase().trim(); // Col F: Uraian Bahan

          const orderMatches =
            !cleanOrder ||
            cleanOrder === "-" ||
            rOrderNo.toLowerCase() === cleanOrder.toLowerCase() ||
            rTrxId.toLowerCase() === cleanOrder.toLowerCase() ||
            (currentItem.transactionId && rTrxId.toLowerCase() === currentItem.transactionId.toLowerCase().trim());

          const itemMatches =
            rItem === cleanOrigName ||
            cleanOrigName.includes(rItem) ||
            rItem.includes(cleanOrigName) ||
            rItem === cleanItemName;

          if (orderMatches && itemMatches) {
            const rekapRowNum = idx + 3; // header is row 1 & 2, data starts row 3
            const newSupplier = updates.supplier !== undefined ? updates.supplier : String(r[4] || "");
            const newItemName = updates.itemName !== undefined ? updates.itemName : String(r[5] || "");
            const newQty = updates.qty !== undefined ? updates.qty : parseCurrencyNumber(r[6]);
            const newUnit = updates.unit !== undefined ? updates.unit : String(r[7] || "");
            const newPrice = updates.price !== undefined ? updates.price : parseCurrencyNumber(r[8]);

            // Update Col E..I (Supplier, Nama Bahan, Qty, Satuan, Harga Pagu)
            rekapBatchUpdates.push({
              range: `'${SHEET_NAMES.PERBANDINGAN_MARGIN}'!E${rekapRowNum}:I${rekapRowNum}`,
              values: [[newSupplier, newItemName, newQty, newUnit, newPrice]],
            });

            // Reapply formulas for Col J (Total Pagu), Col M (Presentasi), Col N (Margin Bersih)
            rekapBatchUpdates.push({
              range: `'${SHEET_NAMES.PERBANDINGAN_MARGIN}'!J${rekapRowNum}`,
              values: [[`=IF(OR(G${rekapRowNum}=""; I${rekapRowNum}=""); ""; G${rekapRowNum} * I${rekapRowNum})`]],
            });
            rekapBatchUpdates.push({
              range: `'${SHEET_NAMES.PERBANDINGAN_MARGIN}'!M${rekapRowNum}:N${rekapRowNum}`,
              values: [[
                `=IF(OR(I${rekapRowNum}=""; K${rekapRowNum}=""); ""; (I${rekapRowNum}-K${rekapRowNum})/I${rekapRowNum})`,
                `=IF(L${rekapRowNum}=""; ""; J${rekapRowNum}-L${rekapRowNum})`,
              ]],
            });

            // Recompute Status for Col O
            const { fulfilledQty, fulfilledTotal, hasInvoice } = extractFulfilledQtyFromRekapRow(r, true);
            const statusVal = computeRekapMarginStatus(
              rekapRowNum,
              newQty,
              newUnit,
              fulfilledQty,
              fulfilledTotal,
              hasInvoice
            );
            rekapBatchUpdates.push({
              range: `'${SHEET_NAMES.PERBANDINGAN_MARGIN}'!O${rekapRowNum}`,
              values: [[statusVal]],
            });
            break;
          }
        }

        if (rekapBatchUpdates.length > 0) {
          await client.spreadsheets.values.batchUpdate({
            spreadsheetId,
            requestBody: {
              valueInputOption: "USER_ENTERED",
              data: rekapBatchUpdates,
            },
          });
          logger.info({ orderNo, itemName: origItemName }, "Cascaded Pagu item update and recomputed status in 06_MARGIN");
        }
      } catch (rekapErr: any) {
        logger.warn({ err: rekapErr?.message }, "Non-critical error cascading to 06_MARGIN");
      }

      // 3. Update Supabase if available
      try {
        const supabase = getSupabaseClient();
        const newQty = updates.qty !== undefined ? updates.qty : currentItem.qty;
        const newPrice = updates.price !== undefined ? updates.price : currentItem.price;
        const newName = updates.itemName !== undefined ? updates.itemName : currentItem.itemName;
        await supabase
          .from("sppg_order_items")
          .update({
            item_name: newName,
            qty: newQty,
            price: newPrice,
            total_price: newQty * newPrice,
          })
          .eq("item_name", origItemName);
      } catch (_) {}

      // 4. Record audit log
      const unitName = this.getUnitNameFromSpreadsheetId(spreadsheetId);
      const auditEntries: MasterAuditLogEntry[] = [];
      if (updates.qty !== undefined) {
        auditEntries.push({
          unitName,
          editor: `${updatedBy} (Pagu Editor)`,
          sheetTab: SHEET_NAMES.PAGU_RINCIAN,
          refId: orderNo,
          columnEdited: `Kuantitas (F) - ${origItemName}`,
          oldValue: currentItem.qty,
          newValue: updates.qty,
          sourceAction: "Pagu Detail Update",
        });
      }
      if (updates.price !== undefined) {
        auditEntries.push({
          unitName,
          editor: `${updatedBy} (Pagu Editor)`,
          sheetTab: SHEET_NAMES.PAGU_RINCIAN,
          refId: orderNo,
          columnEdited: `Harga Pagu (H) - ${origItemName}`,
          oldValue: currentItem.price,
          newValue: updates.price,
          sourceAction: "Pagu Detail Update",
        });
      }
      if (updates.supplier !== undefined) {
        auditEntries.push({
          unitName,
          editor: `${updatedBy} (Pagu Editor)`,
          sheetTab: SHEET_NAMES.PAGU_RINCIAN,
          refId: orderNo,
          columnEdited: `Target Rekanan (D) - ${origItemName}`,
          oldValue: currentItem.supplier,
          newValue: updates.supplier,
          sourceAction: "Pagu Detail Update",
        });
      }
      if (auditEntries.length > 0) {
        await this.appendMasterAuditLogsBatch(auditEntries).catch(() => {});
      }

      const updatedItem: PaguRincianItem = {
        ...currentItem,
        supplier: updates.supplier !== undefined ? updates.supplier : currentItem.supplier,
        itemName: updates.itemName !== undefined ? updates.itemName : currentItem.itemName,
        qty: updates.qty !== undefined ? updates.qty : currentItem.qty,
        unit: updates.unit !== undefined ? updates.unit : currentItem.unit,
        price: updates.price !== undefined ? updates.price : currentItem.price,
        totalAmount:
          (updates.qty !== undefined ? updates.qty : currentItem.qty) *
          (updates.price !== undefined ? updates.price : currentItem.price),
      };

      return {
        success: true,
        message: `Rincian bahan "${updatedItem.itemName}" berhasil diperbarui di Tab 03 & Tab 05.`,
        updatedItem,
      };
    } catch (err: any) {
      logger.error({ err: err?.message, spreadsheetId, orderNo, itemRowIndex }, "Failed to update Pagu item detail");
      return { success: false, message: `Gagal memperbarui rincian bahan: ${err?.message || err}` };
    }
  }

  /**
   * Intelligently queries Pagu items by orderRef (IH001, 03/31/08/26) and itemName
   */
  async findPaguItemByQuery(
    spreadsheetId: string,
    orderRef?: string,
    itemName?: string
  ): Promise<FindPaguItemResult> {
    await this.ensure5TabStructure(spreadsheetId);
    const availableOrders = this.fetchOrders
      ? await this.fetchOrders(spreadsheetId)
      : await this.getPaguOrders(spreadsheetId);

    let matchedOrder: PaguOrderSummary | null = null;
    if (orderRef) {
      const cleanRef = orderRef.trim().toLowerCase();
      matchedOrder =
        availableOrders.find((o) => {
          const tId = (o.transactionId || "").toLowerCase();
          const oNo = o.orderNo.toLowerCase();
          return tId.includes(cleanRef) || oNo === cleanRef || cleanRef.includes(oNo);
        }) || null;
    }

    // If orderRef was not specified or matched, but only 1 order exists
    if (!matchedOrder && !orderRef && availableOrders.length === 1) {
      matchedOrder = availableOrders[0];
    }

    if (matchedOrder) {
      const allItemsInOrder = this.fetchOrderItems
        ? await this.fetchOrderItems(spreadsheetId, matchedOrder.orderNo)
        : await this.getPaguOrderItems(spreadsheetId, matchedOrder.orderNo);

      if (itemName) {
        const cleanItem = itemName.toLowerCase().trim();
        // 1. Exact match
        let matchingItems = allItemsInOrder.filter(
          (it) => it.itemName.toLowerCase().trim() === cleanItem
        );
        // 2. Substring match
        if (matchingItems.length === 0) {
          matchingItems = allItemsInOrder.filter((it) => {
            const itName = it.itemName.toLowerCase().trim();
            return itName.includes(cleanItem) || cleanItem.includes(itName);
          });
        }
        const foundItem = matchingItems.length === 1 ? matchingItems[0] : null;

        return {
          order: matchedOrder,
          foundItem,
          allItemsInOrder,
          matchingItems,
          availableOrders,
        };
      }

      return {
        order: matchedOrder,
        foundItem: null,
        allItemsInOrder,
        matchingItems: [],
        availableOrders,
      };
    }

    // If order is not identified but itemName is provided, search across all items in Tab 03
    if (itemName) {
      const client = await this.getClient();
      const res = await client.spreadsheets.values.get({
        spreadsheetId,
        range: `'${SHEET_NAMES.PAGU_RINCIAN}'!A2:K`,
      });
      const rows = res.data.values || [];
      const cleanItem = itemName.toLowerCase().trim();
      const matches: PaguRincianItem[] = [];

      for (let idx = 0; idx < rows.length; idx++) {
        const row = rows[idx];
        const rItem = String(row[3] || "").toLowerCase().trim();
        if (rItem === cleanItem || rItem.includes(cleanItem) || cleanItem.includes(rItem)) {
          const qty = parseCurrencyNumber(row[5]);
          const price = parseCurrencyNumber(row[7]);
          matches.push({
            orderNo: String(row[0] || "").trim(),
            transactionId: String(row[1] || "").trim(),
            itemIndex: parseInt(String(row[2] || "0"), 10) || matches.length + 1,
            rowIndex: idx + 2,
            supplier: String(row[4] || "").trim(),
            itemName: String(row[3] || "").trim(),
            qty,
            unit: String(row[6] || "").trim(),
            price,
            totalAmount: parseCurrencyNumber(row[8]) || qty * price,
            notes: String(row[9] || "").trim(),
          });
        }
      }

      if (matches.length === 1) {
        const single = matches[0];
        const order = availableOrders.find((o) => o.orderNo === single.orderNo) || null;
        const allItemsInOrder = await this.getPaguOrderItems(spreadsheetId, single.orderNo);
        return {
          order,
          foundItem: single,
          allItemsInOrder,
          matchingItems: [single],
          availableOrders,
        };
      }

      return {
        order: null,
        foundItem: null,
        allItemsInOrder: [],
        matchingItems: matches,
        availableOrders,
      };
    }

    return {
      order: null,
      foundItem: null,
      allItemsInOrder: [],
      matchingItems: [],
      availableOrders,
    };
  }

  /**
   * Adds a new Pagu item to an existing PO by inserting a row right after the last item of that PO
   * in Tab 03_PAGU_RINCIAN and Tab 05_REKAP_MARGIN, shifting any rows below down.
   */
  async addPaguItemToOrder(
    spreadsheetId: string,
    orderNo: string,
    item: {
      supplier?: string;
      itemName: string;
      qty: number;
      unit?: string;
      price: number;
      notes?: string;
    },
    addedBy = "Telegram User"
  ): Promise<{ success: boolean; message: string; addedItem?: PaguRincianItem }> {
    await this.ensure5TabStructure(spreadsheetId);
    const client = await this.getClient();
    try {
      const orders = await this.getPaguOrders(spreadsheetId);
      const cleanOrderNo = orderNo.trim();
      const order = orders.find(
        (o) => o.orderNo.toLowerCase() === cleanOrderNo.toLowerCase()
      );
      const transactionId = order?.transactionId || `PO-${cleanOrderNo}`;
      const orderDate = order?.orderDate || new Date().toISOString().split("T")[0];

      // 1. Get numeric sheetIds for Tab 03 and Tab 06
      const meta = await client.spreadsheets.get({ spreadsheetId });
      const sheetMap = new Map<string, number>();
      meta.data.sheets?.forEach((s) => {
        if (s.properties?.title && typeof s.properties?.sheetId === "number") {
          sheetMap.set(s.properties.title, s.properties.sheetId);
        }
      });
      const rincianSheetId = sheetMap.get(SHEET_NAMES.RINCIAN_PENDAPATAN) ?? SHEET_IDS.RINCIAN_PENDAPATAN;
      const rekapSheetId = sheetMap.get(SHEET_NAMES.PERBANDINGAN_MARGIN) ?? SHEET_IDS.PERBANDINGAN_MARGIN;

      // 2. Find the last row of cleanOrderNo in 03_RINCIAN_PENDAPATAN
      const rincianRes = await client.spreadsheets.values.get({
        spreadsheetId,
        range: `'${SHEET_NAMES.RINCIAN_PENDAPATAN}'!A:C`,
      });
      const rincianRows = rincianRes.data.values || [];
      let lastRincianRowIndex = -1;
      let lastItemIndex = 0;

      for (let i = 0; i < rincianRows.length; i++) {
        const row = rincianRows[i];
        if (String(row[0] || "").trim().toLowerCase() === cleanOrderNo.toLowerCase()) {
          lastRincianRowIndex = i + 1; // 1-based
          const parsedIdx = parseInt(String(row[2] || "0"), 10);
          if (!isNaN(parsedIdx) && parsedIdx > lastItemIndex) {
            lastItemIndex = parsedIdx;
          }
        }
      }

      const nextItemIndex = lastItemIndex + 1;
      const unit = item.unit || "satuan";
      const supplier = item.supplier || "Lainnya";
      const notes = item.notes || "-";

      let targetRincianRowIdx: number;

      if (lastRincianRowIndex > 0) {
        // Insert dimension right after the last item of this PO (0-based startIndex = lastRincianRowIndex)
        targetRincianRowIdx = lastRincianRowIndex + 1;
        await client.spreadsheets.batchUpdate({
          spreadsheetId,
          requestBody: {
            requests: [
              {
                insertDimension: {
                  range: {
                    sheetId: rincianSheetId,
                    dimension: "ROWS",
                    startIndex: lastRincianRowIndex,
                    endIndex: lastRincianRowIndex + 1,
                  },
                  inheritFromBefore: true,
                },
              },
            ],
          },
        });

        // Write values to the newly inserted row in Tab 03
        await client.spreadsheets.values.update({
          spreadsheetId,
          range: `'${SHEET_NAMES.RINCIAN_PENDAPATAN}'!A${targetRincianRowIdx}:L${targetRincianRowIdx}`,
          valueInputOption: "USER_ENTERED",
          requestBody: {
            values: [
              [
                cleanOrderNo,
                transactionId,
                nextItemIndex,
                item.itemName,
                supplier,
                item.qty,
                unit,
                item.price,
                `=IF(OR(F${targetRincianRowIdx}=""; H${targetRincianRowIdx}=""); ""; F${targetRincianRowIdx} * H${targetRincianRowIdx})`,
                addedBy || "Pengguna",
                getWibTimestamp(),
                notes,
              ],
            ],
          },
        });
      } else {
        // Fallback: append at the end if order had no existing rows
        const fallbackCount = rincianRows.length;
        targetRincianRowIdx = Math.max(fallbackCount + 1, 2);
        const rincianRow = [
          cleanOrderNo,
          transactionId,
          nextItemIndex,
          item.itemName,
          supplier,
          item.qty,
          unit,
          item.price,
          `=IF(OR(F${targetRincianRowIdx}=""; H${targetRincianRowIdx}=""); ""; F${targetRincianRowIdx} * H${targetRincianRowIdx})`,
          addedBy || "Pengguna",
          getWibTimestamp(),
          notes,
        ];
        await this.appendRowsSafely(spreadsheetId, SHEET_NAMES.RINCIAN_PENDAPATAN, [rincianRow]);
      }

      // 3. Find the last row of cleanOrderNo in 06_PERBANDINGAN_MARGIN and insert row similarly
      const rekapRes = await client.spreadsheets.values.get({
        spreadsheetId,
        range: `'${SHEET_NAMES.PERBANDINGAN_MARGIN}'!A:A`,
      });
      const rekapRows = rekapRes.data.values || [];
      let lastRekapRowIndex = -1;

      for (let i = 0; i < rekapRows.length; i++) {
        const row = rekapRows[i];
        if (String(row[0] || "").trim().toLowerCase() === cleanOrderNo.toLowerCase()) {
          lastRekapRowIndex = i + 1; // 1-based
        }
      }

      let targetRekapRowIdx: number;

      if (lastRekapRowIndex > 0) {
        targetRekapRowIdx = lastRekapRowIndex + 1;
        await client.spreadsheets.batchUpdate({
          spreadsheetId,
          requestBody: {
            requests: [
              {
                insertDimension: {
                  range: {
                    sheetId: rekapSheetId,
                    dimension: "ROWS",
                    startIndex: lastRekapRowIndex,
                    endIndex: lastRekapRowIndex + 1,
                  },
                  inheritFromBefore: true,
                },
              },
            ],
          },
        });

        await client.spreadsheets.values.update({
          spreadsheetId,
          range: `'${SHEET_NAMES.PERBANDINGAN_MARGIN}'!A${targetRekapRowIdx}:O${targetRekapRowIdx}`,
          valueInputOption: "USER_ENTERED",
          requestBody: {
            values: [
              [
                cleanOrderNo,
                transactionId,
                "-",
                orderDate,
                supplier,
                item.itemName,
                item.qty,
                unit,
                item.price,
                `=IF(OR(G${targetRekapRowIdx}=""; I${targetRekapRowIdx}=""); ""; G${targetRekapRowIdx} * I${targetRekapRowIdx})`,
                "",
                "",
                `=IF(OR(I${targetRekapRowIdx}=""; K${targetRekapRowIdx}=""); ""; (I${targetRekapRowIdx}-K${targetRekapRowIdx})/I${targetRekapRowIdx})`,
                `=IF(L${targetRekapRowIdx}=""; ""; J${targetRekapRowIdx}-L${targetRekapRowIdx})`,
                `=IF(L${targetRekapRowIdx}=""; "🟡 MENUNGGU INVOICE"; IF(N${targetRekapRowIdx}>0; "🟢 HEMAT"; IF(N${targetRekapRowIdx}=0; "🟢 PAS"; "🔴 OVER BUDGET")))`,
              ],
            ],
          },
        });
      } else {
        const fallbackRekapCount = rekapRows.length;
        targetRekapRowIdx = Math.max(fallbackRekapCount + 1, 3);
        const rekapRow = [
          cleanOrderNo,
          transactionId,
          "-",
          orderDate,
          supplier,
          item.itemName,
          item.qty,
          unit,
          item.price,
          `=IF(OR(G${targetRekapRowIdx}=""; I${targetRekapRowIdx}=""); ""; G${targetRekapRowIdx} * I${targetRekapRowIdx})`,
          "",
          "",
          `=IF(OR(I${targetRekapRowIdx}=""; K${targetRekapRowIdx}=""); ""; (I${targetRekapRowIdx}-K${targetRekapRowIdx})/I${targetRekapRowIdx})`,
          `=IF(L${targetRekapRowIdx}=""; ""; J${targetRekapRowIdx}-L${targetRekapRowIdx})`,
          `=IF(L${targetRekapRowIdx}=""; "🟡 MENUNGGU INVOICE"; IF(N${targetRekapRowIdx}>0; "🟢 HEMAT"; IF(N${targetRekapRowIdx}=0; "🟢 PAS"; "🔴 OVER BUDGET")))`,
        ];
        await this.appendRowsSafely(spreadsheetId, SHEET_NAMES.PERBANDINGAN_MARGIN, [rekapRow]);
      }

      // 3b. Cascade updates to 02_PENDAPATAN (Col E, F, G, and Col J Keterangan Edit Trail)
      const tab02Res = await client.spreadsheets.values.get({
        spreadsheetId,
        range: `'${SHEET_NAMES.PAGU_RINGKASAN}'!A2:K`,
      });
      const tab02Rows = tab02Res.data.values || [];
      let tab02RowIdx = -1;
      for (let i = 0; i < tab02Rows.length; i++) {
        const r = tab02Rows[i];
        if (
          String(r[0] || "").trim().toLowerCase() === cleanOrderNo.toLowerCase() ||
          String(r[1] || "").trim().toLowerCase() === transactionId.toLowerCase()
        ) {
          tab02RowIdx = i + 2; // 1-based index (header is row 1)
          break;
        }
      }

      if (tab02RowIdx > 0) {
        const updatedTab03Res = await client.spreadsheets.values.get({
          spreadsheetId,
          range: `'${SHEET_NAMES.RINCIAN_PENDAPATAN}'!A2:L`,
        });
        const upRows = updatedTab03Res.data.values || [];
        const distinctSuppliers = new Set<string>();
        for (let i = 0; i < upRows.length; i++) {
          const r = upRows[i];
          if (
            String(r[0] || "").trim().toLowerCase() === cleanOrderNo.toLowerCase() ||
            String(r[1] || "").trim().toLowerCase() === transactionId.toLowerCase()
          ) {
            const sup = String(r[4] || "").trim();
            if (sup && sup !== "-") {
              distinctSuppliers.add(sup.toLowerCase());
            }
          }
        }

        const existingNotes = String(tab02Rows[tab02RowIdx - 2][9] || "").trim();
        let baseNotes = existingNotes;
        if (baseNotes.startsWith("[Edit] ")) {
          baseNotes = baseNotes.substring(7).trim();
        }
        const editLine = `[Edit ${formatWibDisplay()}] Tambah bahan: ${item.itemName} ${item.qty} ${unit} @ ${formatRupiah(item.price)} (${supplier}) (oleh ${addedBy})`;
        const updatedNotes = (baseNotes && baseNotes !== "-")
          ? `${baseNotes}\n${editLine}`
          : editLine;

        await client.spreadsheets.values.batchUpdate({
          spreadsheetId,
          requestBody: {
            valueInputOption: "USER_ENTERED",
            data: [
              {
                range: `'${SHEET_NAMES.PAGU_RINGKASAN}'!D${tab02RowIdx}:F${tab02RowIdx}`,
                values: [
                  [
                    `=COUNTIF('03_RINCIAN_PENDAPATAN'!$B:$B; B${tab02RowIdx}) & " Item"`,
                    `${distinctSuppliers.size} Supplier`,
                    `=SUMIF('03_RINCIAN_PENDAPATAN'!$B:$B; B${tab02RowIdx}; '03_RINCIAN_PENDAPATAN'!$I:$I)`,
                  ],
                ],
              },
              {
                range: `'${SHEET_NAMES.PAGU_RINGKASAN}'!J${tab02RowIdx}`,
                values: [[updatedNotes]],
              },
            ],
          },
        });
      }

      // 4. Record Master Audit Log
      const unitName = this.getUnitNameFromSpreadsheetId(spreadsheetId);
      await this.appendMasterAuditLogsBatch([
        {
          unitName,
          editor: `${addedBy} (Pagu Adder)`,
          sheetTab: SHEET_NAMES.RINCIAN_PENDAPATAN,
          refId: cleanOrderNo,
          columnEdited: `Sisip Bahan Baru di PO ${cleanOrderNo} (Baris ${targetRincianRowIdx}) - ${item.itemName}`,
          oldValue: "-",
          newValue: `${item.qty} ${unit} @ Rp ${item.price}`,
          sourceAction: "Pagu Detail Add (Insert Row)",
        },
      ]).catch(() => {});

      // 5. Update Master Dashboard Total if available
      if (env.GOOGLE_SHEET_ID_MASTER && spreadsheetId !== env.GOOGLE_SHEET_ID_MASTER) {
        try {
          const itemsInOrder = await this.getPaguOrderItems(spreadsheetId, cleanOrderNo);
          const newTotal = itemsInOrder.reduce((acc, it) => acc + it.totalAmount, 0);
          await this.masterSyncService.updateMasterTransactionRow(cleanOrderNo, { total_amount: newTotal });
        } catch (_) {}
      }

      const addedItem: PaguRincianItem = {
        orderNo: cleanOrderNo,
        transactionId,
        itemIndex: nextItemIndex,
        rowIndex: targetRincianRowIdx,
        supplier,
        itemName: item.itemName,
        qty: item.qty,
        unit,
        price: item.price,
        totalAmount: item.qty * item.price,
        notes,
      };

      return {
        success: true,
        message: `Bahan "${item.itemName}" berhasil disisipkan di baris ke-${targetRincianRowIdx} (Tab 03) dan baris ke-${targetRekapRowIdx} (Tab 06). Baris di bawahnya telah bergeser turun secara otomatis.`,
        addedItem,
      };
    } catch (err: any) {
      logger.error({ err: err?.message, spreadsheetId, orderNo, item }, "Failed to insert Pagu item to order");
      return { success: false, message: `Gagal menambahkan bahan baru: ${err?.message || err}` };
    }
  }

  insertPaguItemToOrder = this.addPaguItemToOrder;

  /**
   * Searches for a specific child item in 03_RINCIAN_PENDAPATAN by orderNo and itemName
   */
  async findPaguChildItem(
    spreadsheetId: string,
    orderNo: string,
    itemName: string
  ): Promise<PaguChildItemFound> {
    await this.ensure5TabStructure(spreadsheetId);
    const client = await this.getClient();

    const cleanOrderNo = (orderNo || "").trim().toLowerCase();
    const cleanTargetName = (itemName || "").trim().toLowerCase();

    const rincianRes = await client.spreadsheets.values.get({
      spreadsheetId,
      range: `'${SHEET_NAMES.RINCIAN_PENDAPATAN}'!A:L`,
    });
    const rincianRows = rincianRes.data.values || [];

    const orderRows: Array<{
      rowIndex: number;
      itemIndex: number;
      orderNo: string;
      transactionId: string;
      supplier: string;
      itemName: string;
      qty: number;
      unit: string;
      price: number;
      total: number;
      notes: string;
    }> = [];

    for (let i = 1; i < rincianRows.length; i++) {
      const row = rincianRows[i];
      const rowOrderNo = String(row[0] || "").trim();
      const rowTrxId = String(row[1] || "").trim();
      const matchesOrder =
        !cleanOrderNo ||
        rowOrderNo.toLowerCase() === cleanOrderNo ||
        rowTrxId.toLowerCase() === cleanOrderNo ||
        (cleanOrderNo.length >= 3 && (
          rowOrderNo.toLowerCase().includes(cleanOrderNo) ||
          cleanOrderNo.includes(rowOrderNo.toLowerCase()) ||
          rowTrxId.toLowerCase().includes(cleanOrderNo) ||
          cleanOrderNo.includes(rowTrxId.toLowerCase())
        ));

      if (matchesOrder) {
        const itemIdx = parseInt(String(row[2] || "1"), 10) || 1;
        const qtyVal = parseCurrencyNumber(row[5]) || 0;
        const priceVal = parseCurrencyNumber(row[7]) || 0;
        const totalVal = parseCurrencyNumber(row[8]) || (qtyVal * priceVal);
        orderRows.push({
          rowIndex: i + 1,
          itemIndex: itemIdx,
          orderNo: rowOrderNo,
          transactionId: rowTrxId,
          itemName: String(row[3] || ""),
          supplier: String(row[4] || ""),
          qty: qtyVal,
          unit: String(row[6] || "satuan"),
          price: priceVal,
          total: totalVal,
          notes: String(row[9] || ""),
        });
      }
    }

    if (orderRows.length === 0) {
      return {
        found: false,
        rowIndex: 0,
        itemIndex: 0,
        orderNo: orderNo.trim(),
        transactionId: "-",
        supplier: "Supplier",
        itemName,
        qty: 0,
        unit: "unit",
        price: 0,
        total: 0,
        notes: "-",
        isOnlyItemInOrder: false,
        siblingCount: 0,
      };
    }

    let matched = orderRows.find((r) => {
      const cleanRowName = r.itemName.toLowerCase().trim();
      return (
        cleanRowName === cleanTargetName ||
        cleanRowName.includes(cleanTargetName) ||
        cleanTargetName.includes(cleanRowName)
      );
    });

    if (!matched) {
      return {
        found: false,
        rowIndex: 0,
        itemIndex: 0,
        orderNo: orderRows[0]?.orderNo || orderNo.trim(),
        transactionId: orderRows[0]?.transactionId || "-",
        supplier: "Supplier",
        itemName,
        qty: 0,
        unit: "unit",
        price: 0,
        total: 0,
        notes: "-",
        isOnlyItemInOrder: orderRows.length === 1,
        siblingCount: orderRows.length,
        otherItems: orderRows.map((r) => r.itemName),
      };
    }

    const otherItems = orderRows
      .filter((r) => r.rowIndex !== matched!.rowIndex)
      .map((r) => r.itemName);

    return {
      found: true,
      rowIndex: matched.rowIndex,
      itemIndex: matched.itemIndex,
      orderNo: matched.orderNo,
      transactionId: matched.transactionId,
      supplier: matched.supplier,
      itemName: matched.itemName,
      qty: matched.qty,
      unit: matched.unit,
      price: matched.price,
      total: matched.total,
      notes: matched.notes,
      isOnlyItemInOrder: orderRows.length === 1,
      siblingCount: orderRows.length,
      otherItems,
    };
  }

  /**
   * Deletes a specific child item row from 03_RINCIAN_PENDAPATAN, reconciles Tab 06,
   * renumbers remaining items, and logs to Master Audit Trail.
   */
  async deletePaguChildItem(
    spreadsheetId: string,
    orderNo: string,
    itemName: string,
    deletedBy = "Telegram User"
  ): Promise<{
    success: boolean;
    message: string;
    deletedItem?: PaguChildItemFound;
  }> {
    try {
      const client = await this.getClient();
      const foundItem = await this.findPaguChildItem(spreadsheetId, orderNo, itemName);

      if (!foundItem.found) {
        const otherHint = foundItem.otherItems && foundItem.otherItems.length > 0
          ? `\n\nBahan yang terdaftar pada ${orderNo}: ${foundItem.otherItems.map(b => `"${b}"`).join(", ")}`
          : "";
        return {
          success: false,
          message: `Rincian bahan "${itemName}" tidak ditemukan pada pagu ${orderNo}.${otherHint}`,
        };
      }

      // 1. Get sheetIds for Tab 03 and Tab 06
      const meta = await client.spreadsheets.get({ spreadsheetId });
      const sheetMap = new Map<string, number>();
      meta.data.sheets?.forEach((s) => {
        if (s.properties?.title && typeof s.properties?.sheetId === "number") {
          sheetMap.set(s.properties.title, s.properties.sheetId);
        }
      });
      const rincianSheetId = sheetMap.get(SHEET_NAMES.RINCIAN_PENDAPATAN) ?? SHEET_IDS.RINCIAN_PENDAPATAN;
      const rekapSheetId = sheetMap.get(SHEET_NAMES.PERBANDINGAN_MARGIN) ?? SHEET_IDS.PERBANDINGAN_MARGIN;

      // 2. Delete row from Tab 03 (03_RINCIAN_PENDAPATAN)
      await client.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: {
          requests: [
            {
              deleteDimension: {
                range: {
                  sheetId: rincianSheetId,
                  dimension: "ROWS",
                  startIndex: foundItem.rowIndex - 1, // 0-based
                  endIndex: foundItem.rowIndex,
                },
              },
            },
          ],
        },
      });

      // 3. Renumber remaining items under foundItem.orderNo in Tab 03
      const rincianPostRes = await client.spreadsheets.values.get({
        spreadsheetId,
        range: `'${SHEET_NAMES.RINCIAN_PENDAPATAN}'!A:C`,
      });
      const postRows = rincianPostRes.data.values || [];
      const cleanMatchedOrder = foundItem.orderNo.trim().toLowerCase();

      const renumberUpdates: { range: string; values: any[][] }[] = [];
      let nextNo = 1;
      for (let r = 1; r < postRows.length; r++) {
        const rowOrd = String(postRows[r][0] || "").trim().toLowerCase();
        if (rowOrd === cleanMatchedOrder) {
          const sheetRow = r + 1;
          renumberUpdates.push({
            range: `'${SHEET_NAMES.RINCIAN_PENDAPATAN}'!C${sheetRow}`,
            values: [[nextNo++]],
          });
        }
      }
      if (renumberUpdates.length > 0) {
        await client.spreadsheets.values.batchUpdate({
          spreadsheetId,
          requestBody: {
            valueInputOption: "USER_ENTERED",
            data: renumberUpdates,
          },
        });
      }

      // 4. Delete matching row from Tab 06 (06_PERBANDINGAN_MARGIN)
      const rekapRes = await client.spreadsheets.values.get({
        spreadsheetId,
        range: `'${SHEET_NAMES.PERBANDINGAN_MARGIN}'!A:F`,
      });
      const rekapRows = rekapRes.data.values || [];
      const itemCleanName = foundItem.itemName.toLowerCase().trim();

      for (let r = 1; r < rekapRows.length; r++) {
        const row = rekapRows[r];
        const rowRef = String(row[0] || "").trim().toLowerCase();
        const rowTrx = String(row[1] || "").trim().toLowerCase();
        const cleanMatchedTrx = foundItem.transactionId ? foundItem.transactionId.trim().toLowerCase() : "";
        const rowName = String(row[5] || "").toLowerCase().trim();

        if (
          (rowRef === cleanMatchedOrder || (cleanMatchedTrx && rowTrx === cleanMatchedTrx)) &&
          (rowName === itemCleanName || rowName.includes(itemCleanName) || itemCleanName.includes(rowName))
        ) {
          await client.spreadsheets.batchUpdate({
            spreadsheetId,
            requestBody: {
              requests: [
                {
                  deleteDimension: {
                    range: {
                      sheetId: rekapSheetId,
                      dimension: "ROWS",
                      startIndex: r,
                      endIndex: r + 1,
                    },
                  },
                },
              ],
            },
          });
          break;
        }
      }

      // 5. Update Master Consolidator if applicable
      if (env.GOOGLE_SHEET_ID_MASTER && spreadsheetId !== env.GOOGLE_SHEET_ID_MASTER) {
        try {
          const itemsInOrder = await this.getPaguOrderItems(spreadsheetId, foundItem.orderNo);
          const newTotal = itemsInOrder.reduce((acc, it) => acc + it.totalAmount, 0);
          await this.masterSyncService.updateMasterTransactionRow(foundItem.orderNo, { total_amount: newTotal });
        } catch (_) {}
      }

      // 6. Record Master Audit Log
      const unitName = this.clientProvider.getUnitNameFromSpreadsheetId(spreadsheetId);
      await this.appendMasterAuditLogsBatch([
        {
          unitName,
          editor: `${deletedBy} (Pagu Child Item Deletion)`,
          sheetTab: SHEET_NAMES.RINCIAN_PENDAPATAN,
          refId: foundItem.orderNo,
          columnEdited: `Hapus Bahan Pagu di ${foundItem.orderNo} (Baris ${foundItem.rowIndex}) - ${foundItem.itemName}`,
          oldValue: `${foundItem.qty} ${foundItem.unit} @ Rp ${foundItem.price} (Total: Rp ${foundItem.total})`,
          newValue: "[DIHAPUS]",
          sourceAction: "Pagu Child Item Delete",
        },
      ]).catch(() => {});

      return {
        success: true,
        message: `Bahan "${foundItem.itemName}" berhasil dihapus dari pagu ${foundItem.orderNo}. Total alokasi pagu berkurang Rp ${foundItem.total.toLocaleString("id-ID")}.`,
        deletedItem: foundItem,
      };
    } catch (err: any) {
      logger.error({ err: err?.message, spreadsheetId, orderNo, itemName }, "Failed to delete pagu child item");
      return {
        success: false,
        message: `Gagal menghapus bahan pagu: ${err?.message || err}`,
      };
    }
  }
}

export interface PaguChildItemFound {
  found: boolean;
  rowIndex: number;       // 1-based row index in Tab 03
  itemIndex: number;      // Col C (No Urut Item)
  orderNo: string;        // Col A
  transactionId: string;  // Col B
  supplier: string;       // Col D
  itemName: string;       // Col E
  qty: number;            // Col F
  unit: string;           // Col G
  price: number;          // Col H
  total: number;          // Col I
  notes: string;          // Col J
  isOnlyItemInOrder: boolean;
  siblingCount: number;
  otherItems?: string[];
}

