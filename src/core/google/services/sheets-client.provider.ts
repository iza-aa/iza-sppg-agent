import { google, sheets_v4 } from "googleapis";
import fs from "fs";
import path from "path";
import { env } from "../../../config/env.js";
import { logger } from "../../utils/logger.js";
import {
  createHeaderStylingBatchRequests,
  createDataValidationBatchRequests,
  createNumberFormattingBatchRequests,
  createConditionalFormattingBatchRequests,
  createBandingBatchRequests,
  createOperationalDashboardStructureBatchRequests,
  getOperationalDashboardValues,
  createOperationalDashboardStylingRequests,
  createOperationalDashboardChartRequest,
  getGuidelineTabValues,
  createGuidelineTabStylingRequests,
  SHEET_NAMES,
  SHEET_IDS,
  hexToRgbColor,
  BGN_PALETTE,
} from "../recipes/index.js";

export function parseCurrencyNumber(val: any): number {
  if (typeof val === "number") return val;
  const str = String(val || "").trim();
  if (!str) return 0;
  const clean = str.replace(/[^\d,.-]/g, "").trim();
  const normalized = clean.replace(/\./g, "").replace(/,/g, ".");
  const num = parseFloat(normalized);
  return isNaN(num) ? 0 : num;
}

export class SheetsClientProvider {
  private sheets: sheets_v4.Sheets | null = null;
  private initializedSpreadsheets = new Set<string>();

  async getClient(): Promise<sheets_v4.Sheets> {
    if (this.sheets) return this.sheets;

    const keyPath = path.resolve(process.cwd(), env.GOOGLE_SERVICE_ACCOUNT_PATH);
    if (!fs.existsSync(keyPath)) {
      throw new Error(`Google service account file not found at: ${keyPath}`);
    }

    const auth = new google.auth.GoogleAuth({
      keyFile: keyPath,
      scopes: ["https://www.googleapis.com/auth/spreadsheets"],
    });

    this.sheets = google.sheets({ version: "v4", auth });
    return this.sheets;
  }

  isInitialized(spreadsheetId: string): boolean {
    return this.initializedSpreadsheets.has(spreadsheetId);
  }

  markInitialized(spreadsheetId: string): void {
    this.initializedSpreadsheets.add(spreadsheetId);
  }

  getUnitNameFromSpreadsheetId(spreadsheetId: string): string {
    if (spreadsheetId === env.GOOGLE_SHEET_ID_PATILA) return "SPPG Patila";
    if (spreadsheetId === env.GOOGLE_SHEET_ID_UNIT2) return "SPPG Buangin";
    if (spreadsheetId === env.GOOGLE_SHEET_ID_UNIT3) return "SPPG Dapur Unit 3";
    return "SPPG Unit";
  }

  getUnitCodeFromSpreadsheetId(spreadsheetId: string): string {
    if (spreadsheetId === env.GOOGLE_SHEET_ID_PATILA) return "01";
    if (spreadsheetId === env.GOOGLE_SHEET_ID_UNIT2) return "02";
    if (spreadsheetId === env.GOOGLE_SHEET_ID_UNIT3) return "03";
    return "01";
  }

  generateTransactionId(
    unitCode: string,
    dateIso: string,
    counter: number,
    type: "income" | "expense"
  ): string {
    const d = new Date(dateIso || new Date());
    const year = String(d.getFullYear() || new Date().getFullYear()).slice(-2);
    const monthLetters = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L"];
    const monthLetter = monthLetters[d.getMonth()] || "A";
    const typePrefix = type === "income" ? "I" : "E";
    const padCounter = String(counter).padStart(3, "0");
    return `SPPG${unitCode}${year}-${typePrefix}${monthLetter}${padCounter}`;
  }

  async appendRowsSafely(
    spreadsheetId: string,
    sheetName: string,
    rows: (string | number)[][]
  ): Promise<number> {
    const client = await this.getClient();

    const colA = await client.spreadsheets.values.get({
      spreadsheetId,
      range: `'${sheetName}'!A:A`,
    });

    const existingRows = (colA.data.values || []).length;
    const startRow = Math.max(existingRows + 1, 2);
    const endRow = startRow + rows.length - 1;

    // Auto-Expand Grid: Check if endRow exceeds current sheet grid rowCount to prevent exceeds grid limits error
    try {
      const meta = await client.spreadsheets.get({
        spreadsheetId,
        fields: "sheets(properties(sheetId,title,gridProperties(rowCount)))",
      });
      const sheetObj = meta.data.sheets?.find((s) => s.properties?.title === sheetName);
      if (sheetObj?.properties?.gridProperties?.rowCount && sheetObj.properties.sheetId !== undefined) {
        const currentMax = sheetObj.properties.gridProperties.rowCount;
        if (endRow >= currentMax) {
          const addRows = Math.max(1000, endRow - currentMax + 500);
          await client.spreadsheets.batchUpdate({
            spreadsheetId,
            requestBody: {
              requests: [
                {
                  appendDimension: {
                    sheetId: sheetObj.properties.sheetId,
                    dimension: "ROWS",
                    length: addRows,
                  },
                },
              ],
            },
          });
          logger.info({ sheetName, added: addRows, newTotal: currentMax + addRows }, "Auto-expanded sheet grid rows");
        }
      }
    } catch (expandErr: any) {
      logger.warn({ expandErr: expandErr?.message || expandErr }, "Grid expansion check notice");
    }

    await client.spreadsheets.values.update({
      spreadsheetId,
      range: `'${sheetName}'!A${startRow}`,
      valueInputOption: "USER_ENTERED",
      requestBody: { values: rows },
    });

    logger.info({ sheetName, startRow, endRow, count: rows.length }, "Appended rows to spreadsheet");
    return startRow;
  }

  async updateCellSafely(spreadsheetId: string, range: string, value: any): Promise<void> {
    const client = await this.getClient();
    await client.spreadsheets.values.update({
      spreadsheetId,
      range,
      valueInputOption: "USER_ENTERED",
      requestBody: { values: [[value]] },
    });
  }

  async ensureHeadersAndFormulas(spreadsheetId: string, unitName = "SPPG Unit", force = false): Promise<void> {
    const client = await this.getClient();

    try {
      if (!force) {
        const check = await client.spreadsheets.values
          .get({
            spreadsheetId,
            range: `'${SHEET_NAMES.DASHBOARD}'!B2`,
          })
          .catch(() => ({ data: { values: null } }));

        const val = check.data?.values?.[0]?.[0] || "";
        if (val.includes("DASHBOARD KEUANGAN") || val.includes("MONITORING REALISASI")) {
          return;
        }
      }

      logger.info({ spreadsheetId, unitName }, "Configuring visual 01_DASHBOARD and clean BGN headers...");

      const meta = await client.spreadsheets.get({ spreadsheetId });
      const sheetMap = new Map<string, number>();
      const existingBandedSheetIds = new Set<number>();
      (meta.data.sheets || []).forEach((s) => {
        if (s.properties?.title && typeof s.properties?.sheetId === "number") {
          sheetMap.set(s.properties.title, s.properties.sheetId);
        }
        if ((s.bandedRanges || []).length > 0 && typeof s.properties?.sheetId === "number") {
          existingBandedSheetIds.add(s.properties.sheetId);
        }
      });

      const firstSheet = (meta.data.sheets || [])[0];
      const firstId = sheetMap.get(SHEET_NAMES.DASHBOARD) ?? sheetMap.get("01_RINGKASAN_EKSEKUTIF") ?? firstSheet?.properties?.sheetId ?? 0;
      const targetSheetObj = (meta.data.sheets || []).find((s) => s.properties?.sheetId === firstId);
      const existingCharts = targetSheetObj?.charts || [];
      const existingChartIds = existingCharts.map((c) => c.chartId!).filter(Boolean);

      const structureReqs = createOperationalDashboardStructureBatchRequests(sheetMap, firstId, existingChartIds);
      await client.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: { requests: structureReqs },
      });

      await Promise.all([
        client.spreadsheets.values.clear({ spreadsheetId, range: `'${SHEET_NAMES.DASHBOARD}'!A1:Z50` }).catch(() => {}),
        client.spreadsheets.values.clear({ spreadsheetId, range: `'${SHEET_NAMES.PAGU_PENERIMAAN}'!A1:Z1` }).catch(() => {}),
        client.spreadsheets.values.clear({ spreadsheetId, range: `'${SHEET_NAMES.RINCIAN_PENDAPATAN}'!A1:Z1` }).catch(() => {}),
        client.spreadsheets.values.clear({ spreadsheetId, range: `'${SHEET_NAMES.PAGU_PENGELUARAN}'!A1:Z1` }).catch(() => {}),
        client.spreadsheets.values.clear({ spreadsheetId, range: `'${SHEET_NAMES.RINCIAN_PENGELUARAN}'!A1:Z1` }).catch(() => {}),
        client.spreadsheets.values.clear({ spreadsheetId, range: `'${SHEET_NAMES.PERBANDINGAN_MARGIN}'!A1:Z1` }).catch(() => {}),
        client.spreadsheets.values.clear({ spreadsheetId, range: `'${SHEET_NAMES.LOG_AKTIVITAS}'!A1:Z1` }).catch(() => {}),
      ]);

      const {
        valuesDashboard,
        valuesHelper,
        tabPaguPenerimaanHeaders,
        tabRincianPendapatanHeaders,
        tabPaguPengeluaranHeaders,
        tabRincianPengeluaranHeaders,
        tabPerbandinganMarginHeaders,
        tabMasterDataHeaders,
        tabLogAktivitasHeaders,
      } = getOperationalDashboardValues(unitName);

      await client.spreadsheets.values.batchUpdate({
        spreadsheetId,
        requestBody: {
          valueInputOption: "USER_ENTERED",
          data: [
            { range: `'${SHEET_NAMES.DASHBOARD}'!A1:K52`, values: valuesDashboard },
            { range: `'${SHEET_NAMES.DASHBOARD}'!M1:M4`, values: valuesHelper },
            { range: `'${SHEET_NAMES.PENDAPATAN}'!A1:J1`, values: tabPaguPenerimaanHeaders },
            { range: `'${SHEET_NAMES.RINCIAN_PENDAPATAN}'!A1:L1`, values: tabRincianPendapatanHeaders },
            { range: `'${SHEET_NAMES.PENGELUARAN}'!A1:L1`, values: tabPaguPengeluaranHeaders },
            { range: `'${SHEET_NAMES.RINCIAN_PENGELUARAN}'!A1:M1`, values: tabRincianPengeluaranHeaders },
            { range: `'${SHEET_NAMES.PERBANDINGAN_MARGIN}'!A1:O2`, values: tabPerbandinganMarginHeaders },
            { range: `'${SHEET_NAMES.MASTER_DATA}'!A1:C1`, values: tabMasterDataHeaders },
            {
              range: `'${SHEET_NAMES.MASTER_DATA}'!E1:E3`,
              values: [
                ['DAFTAR ID PENDAPATAN'],
                ['SEMUA ID'],
                [`=IFERROR(SORT(UNIQUE(FILTER('${SHEET_NAMES.PENDAPATAN}'!B2:B; '${SHEET_NAMES.PENDAPATAN}'!B2:B<>""))); "")`],
              ],
            },
            { range: `'${SHEET_NAMES.LOG_AKTIVITAS}'!A1:I1`, values: tabLogAktivitasHeaders },
          ],
        },
      });

      // 1. Dashboard styling & chart
      const dashRequests: sheets_v4.Schema$Request[] = [
        ...createOperationalDashboardStylingRequests(firstId),
      ];
      if (existingChartIds.length === 0) {
        dashRequests.push(createOperationalDashboardChartRequest(firstId));
      }

      await client.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: { requests: dashRequests },
      });

      // 2. Tab headers, number formatting, validations, and banding
      const generalRequests: sheets_v4.Schema$Request[] = [
        ...createHeaderStylingBatchRequests(sheetMap),
        ...createNumberFormattingBatchRequests(sheetMap),
        ...createDataValidationBatchRequests(sheetMap),
        ...createConditionalFormattingBatchRequests(sheetMap),
        ...createBandingBatchRequests(sheetMap, existingBandedSheetIds),
      ];

      if (generalRequests.length > 0) {
        await client.spreadsheets.batchUpdate({
          spreadsheetId,
          requestBody: { requests: generalRequests },
        });
      }

      await this.ensureGuidelineTab(spreadsheetId, unitName, force);

      logger.info({ spreadsheetId, unitName }, "Successfully established BGN visual dashboard and clean headers");
    } catch (err: any) {
      logger.warn({ err: err?.message || err, spreadsheetId }, "Note writing dashboard headers and formulas");
    }
  }

  async applyBandingToMissingSheets(spreadsheetId: string): Promise<void> {
    const client = await this.getClient();
    const meta = await client.spreadsheets.get({ spreadsheetId });
    const sheetMap = new Map<string, number>();
    const existingBandedSheetIds = new Set<number>();
    (meta.data.sheets || []).forEach((s) => {
      if (s.properties?.title && typeof s.properties?.sheetId === "number") {
        sheetMap.set(s.properties.title, s.properties.sheetId);
      }
      if ((s.bandedRanges || []).length > 0 && typeof s.properties?.sheetId === "number") {
        existingBandedSheetIds.add(s.properties.sheetId);
      }
    });

    const requests = createBandingBatchRequests(sheetMap, existingBandedSheetIds);
    if (requests.length > 0) {
      await client.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: { requests },
      });
      logger.info({ spreadsheetId, addedCount: requests.length }, "Applied zebra banding to unbanded sheets");
    }
  }

  async warmUp(spreadsheetIds: string[], ensureStructureFn: (id: string) => Promise<void>): Promise<void> {
    for (const id of spreadsheetIds) {
      if (!id || this.initializedSpreadsheets.has(id)) continue;
      ensureStructureFn(id).catch((err) => {
        logger.debug({ err: err?.message, id }, "Background spreadsheet warm-up note");
      });
    }
  }

  /**
   * Ensures Tab 00_PANDUAN_OPERASIONAL exists and is populated with BGN guideline content.
   * Creates tab at index 0 if missing; skips data re-write unless force=true.
   */
  async ensureGuidelineTab(spreadsheetId: string, unitName = "SPPG Unit", force = false): Promise<void> {
    const client = await this.getClient();
    try {
      const meta = await client.spreadsheets.get({ spreadsheetId });
      const sheets = meta.data.sheets || [];
      const guidelineSheet = sheets.find((s) => s.properties?.title === SHEET_NAMES.PANDUAN);
      const existingSheetIds = new Set(sheets.map((s) => s.properties?.sheetId));

      let sheetId: number;

      if (!guidelineSheet) {
        // Create tab at index 0 (leftmost position)
        const targetSheetId = existingSheetIds.has(SHEET_IDS.PANDUAN) ? undefined : SHEET_IDS.PANDUAN;
        const res = await client.spreadsheets.batchUpdate({
          spreadsheetId,
          requestBody: {
            requests: [{
              addSheet: {
                properties: {
                  ...(targetSheetId ? { sheetId: targetSheetId } : {}),
                  title: SHEET_NAMES.PANDUAN,
                  index: 0,
                  tabColorStyle: { rgbColor: hexToRgbColor(BGN_PALETTE.DEEP_NAVY) },
                  gridProperties: { rowCount: 100, columnCount: 10, frozenRowCount: 2 },
                },
              },
            }],
          },
        });
        sheetId = res.data.replies?.[0]?.addSheet?.properties?.sheetId as number;
        logger.info({ spreadsheetId, sheetId }, "Created 00_PANDUAN_OPERASIONAL tab");
      } else {
        sheetId = guidelineSheet.properties!.sheetId as number;
        // Skip data rewrite unless force=true
        if (!force) {
          logger.debug({ spreadsheetId }, "00_PANDUAN_OPERASIONAL already exists, skipping");
          return;
        }
      }

      if (typeof sheetId !== "number") return;

      const values = getGuidelineTabValues(unitName);
      await client.spreadsheets.values.update({
        spreadsheetId,
        range: `'${SHEET_NAMES.PANDUAN}'!A1:F${values.length}`,
        valueInputOption: "USER_ENTERED",
        requestBody: { values },
      });

      const stylingReqs = createGuidelineTabStylingRequests(sheetId, values.length);
      await client.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: { requests: stylingReqs },
      });

      logger.info({ spreadsheetId, unitName }, "00_PANDUAN_OPERASIONAL tab populated and styled");
    } catch (err: any) {
      logger.warn({ err: err?.message || err, spreadsheetId }, "Note ensuring guideline tab");
    }
  }

  /**
   * Melakukan migrasi penamaan tabset ke format ringkas (Title Case) dan standarisasi header Kolom K (Waktu Input)
   */
  async migrateTabNamesAndHeaders(spreadsheetId: string, unitName = "SPPG Unit"): Promise<{ renamedCount: number }> {
    const client = await this.getClient();
    const meta = await client.spreadsheets.get({ spreadsheetId });
    const sheets = meta.data.sheets || [];
    const renameRequests: sheets_v4.Schema$Request[] = [];

    const renamePairs: [string[], string][] = [
      [["02_PAGU_PENERIMAAN", "02_PENDAPATAN_SPPG", "02_PAGU_RINGKASAN"], SHEET_NAMES.PENDAPATAN],
      [["03_RINCIAN_PENDAPATAN", "03_PAGU_RINCIAN"], SHEET_NAMES.RINCIAN_PENDAPATAN],
      [["04_PAGU_PENGELUARAN", "03_PENGELUARAN_SUPPLIER", "04_PENGELUARAN_SUPPLIER"], SHEET_NAMES.PENGELUARAN],
      [["05_RINCIAN_PENGELUARAN"], SHEET_NAMES.RINCIAN_PENGELUARAN],
      [["06_PERBANDINGAN_MARGIN", "06_REKAP_MARGIN", "04_REKAP_MARGIN"], SHEET_NAMES.MARGIN],
      [["07_MASTER_DATA", "06_MASTER_DATA", "05_MASTER_DATA"], SHEET_NAMES.MASTER_DATA],
      [["08_LOG_AKTIVITAS", "07_LOG_AKTIVITAS"], SHEET_NAMES.LOG_AKTIVITAS],
    ];

    for (const [oldTitles, targetTitle] of renamePairs) {
      const alreadyHasTarget = sheets.some((s) => s.properties?.title === targetTitle);
      if (!alreadyHasTarget) {
        for (const old of oldTitles) {
          const matched = sheets.find((s) => s.properties?.title?.toLowerCase() === old.toLowerCase());
          if (matched && matched.properties?.sheetId !== undefined) {
            renameRequests.push({
              updateSheetProperties: {
                properties: {
                  sheetId: matched.properties.sheetId,
                  title: targetTitle,
                },
                fields: "title",
              },
            });
            logger.info({ oldTitle: matched.properties.title, targetTitle }, "Renaming tab in spreadsheet");
            break;
          }
        }
      }
    }

    // Ensure Tab 07 (07_AKTIVITAS) exists
    const hasLogTab = sheets.some((s) => s.properties?.title === SHEET_NAMES.LOG_AKTIVITAS);
    if (!hasLogTab) {
      renameRequests.push({
        addSheet: {
          properties: {
            sheetId: SHEET_IDS.LOG_AKTIVITAS,
            title: SHEET_NAMES.LOG_AKTIVITAS,
            index: sheets.length,
            tabColorStyle: { rgbColor: hexToRgbColor(BGN_PALETTE.SLATE_GRAY) },
            gridProperties: {
              rowCount: 5000,
              columnCount: 10,
              frozenRowCount: 1,
            },
          },
        },
      });
      logger.info({ spreadsheetId }, "Adding missing 07_AKTIVITAS tab in migration");
    }

    if (renameRequests.length > 0) {
      await client.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: { requests: renameRequests },
      });
      logger.info({ count: renameRequests.length, spreadsheetId }, "Successfully renamed tabs / added tabs");
    }

    // Update header rows on all tabs
    const {
      tabPaguPenerimaanHeaders,
      tabRincianPendapatanHeaders,
      tabPaguPengeluaranHeaders,
      tabRincianPengeluaranHeaders,
      tabPerbandinganMarginHeaders,
      tabLogAktivitasHeaders,
    } = getOperationalDashboardValues(unitName);

    await client.spreadsheets.values.batchUpdate({
      spreadsheetId,
      requestBody: {
        valueInputOption: "USER_ENTERED",
        data: [
          { range: `'${SHEET_NAMES.PENDAPATAN}'!A1:J1`, values: tabPaguPenerimaanHeaders },
          { range: `'${SHEET_NAMES.RINCIAN_PENDAPATAN}'!A1:L1`, values: tabRincianPendapatanHeaders },
          { range: `'${SHEET_NAMES.PENGELUARAN}'!A1:L1`, values: tabPaguPengeluaranHeaders },
          { range: `'${SHEET_NAMES.RINCIAN_PENGELUARAN}'!A1:M1`, values: tabRincianPengeluaranHeaders },
          { range: `'${SHEET_NAMES.MARGIN}'!A1:O2`, values: tabPerbandinganMarginHeaders },
          { range: `'${SHEET_NAMES.LOG_AKTIVITAS}'!A1:I1`, values: tabLogAktivitasHeaders },
        ],
      },
    }).catch((err) => {
      logger.warn({ err: err?.message || err }, "Note updating headers during migration");
    });

    // Re-apply styling batch requests
    const updatedMeta = await client.spreadsheets.get({ spreadsheetId });
    const updatedMap = new Map<string, number>();
    (updatedMeta.data.sheets || []).forEach((s) => {
      if (s.properties?.title && typeof s.properties?.sheetId === "number") {
        updatedMap.set(s.properties.title, s.properties.sheetId);
      }
    });

    const stylingRequests = [
      ...createHeaderStylingBatchRequests(updatedMap),
      ...createNumberFormattingBatchRequests(updatedMap),
    ];
    await client.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: { requests: stylingRequests },
    }).catch(() => {});

    await this.ensureGuidelineTab(spreadsheetId, unitName, false);

    return { renamedCount: renameRequests.length };
  }
}

