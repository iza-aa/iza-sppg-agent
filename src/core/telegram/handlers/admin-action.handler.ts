import { Context, InlineKeyboard } from "grammy";
import { BotContext } from "../types/bot-context.js";
import { googleSheetsService } from "../../google/sheets.service.js";
import { escapeHtml } from "../formatter.js";
import { logger } from "../../utils/logger.js";

export async function handleAdminTrxCallback(bCtx: BotContext, ctx: Context): Promise<void> {
  const queryData = ctx.callbackQuery?.data;
  const userId = ctx.from?.id;
  if (!queryData || !userId) return;

  const isAdmin = await bCtx.userRepo.isAdminOrSuperAdmin(userId);
  if (!isAdmin) {
    await ctx.answerCallbackQuery({
      text: "⛔ Akses Ditolak: Fitur ini khusus untuk Admin / Super Admin.",
      show_alert: true,
    });
    return;
  }

  const parts = queryData.split(":");
  const action = parts[1];
  const trxId = parts.slice(2).join(":");

  if (action === "del") {
    const confirmKeyboard = new InlineKeyboard()
      .text("⚠️ Ya, Hapus dari Sheets", `admin_trx:confirm_del:${trxId}`)
      .row()
      .text("❌ Batal", `admin_trx:cancel:${trxId}`);

    await ctx.editMessageReplyMarkup({ reply_markup: confirmKeyboard });
    await ctx.answerCallbackQuery({ text: "Konfirmasi penghapusan transaksi..." });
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
      const result = await googleSheetsService.deleteTransactionRow(
        bCtx.unitConfig.spreadsheetId,
        trxId
      );

      if (result.success) {
        const originalText = ctx.callbackQuery?.message?.text || "";
        await ctx.editMessageText(
          `${originalText}\n\n` +
            `🗑️ <b>[TRANSAKSI TELAH DIHAPUS DARI GOOGLE SHEETS OLEH ADMIN]</b>`,
          { parse_mode: "HTML" }
        );
        await ctx.answerCallbackQuery({ text: "✅ Transaksi berhasil dihapus dari Google Sheets!" });
      } else {
        await ctx.answerCallbackQuery({
          text: `⚠️ ${result.message || "Transaksi tidak ditemukan di Sheets"}`,
          show_alert: true,
        });
      }
    } catch (err) {
      logger.error({ err, trxId }, "Gagal menghapus transaksi via admin callback");
      await ctx.answerCallbackQuery({
        text: "❌ Terjadi kesalahan saat menghapus transaksi.",
        show_alert: true,
      });
    }
    return;
  }

  if (action === "edit") {
    const state = bCtx.getState(userId);
    state.editingTransactionId = trxId;
    await ctx.answerCallbackQuery({ text: "Membuka input koreksi..." });
    const prompt = await ctx.reply(
      `✏️ <b>Koreksi Transaksi <code>${escapeHtml(trxId)}</code></b>\n\n` +
        `Ketik <b>nominal baru</b> (contoh: <code>850000</code> atau <code>850rb</code>):`,
      { parse_mode: "HTML" }
    );
    state.promptMsgId = prompt.message_id;
  }
}
