import { InlineKeyboard } from "grammy";
import { formatRupiah, escapeHtml } from "../formatter.js";
import { logger } from "../../utils/logger.js";

export class AdminNotifierService {
  /**
   * Mengirim notifikasi belanja masuk ke semua Admin unit terkait
   * Dilengkapi tombol aksi 1-tap: [✏️ Edit] dan [🗑️ Hapus]
   */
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

  /**
   * Mengirim notifikasi surat pesanan SPPG masuk ke semua Admin unit terkait
   */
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
