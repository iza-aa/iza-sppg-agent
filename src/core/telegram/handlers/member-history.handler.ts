import { Context, InlineKeyboard } from "grammy";
import { BotContext } from "../types/bot-context.js";
import { googleSheetsService } from "../../google/sheets.service.js";
import { formatRupiah, escapeHtml } from "../formatter.js";
import { logger } from "../../utils/logger.js";

export async function handleMyInputs(bCtx: BotContext, ctx: Context): Promise<void> {
  const userId = ctx.from?.id;
  if (!userId) return;

  const user = await bCtx.userRepo.getUser(userId);
  const userName = user?.first_name || ctx.from?.first_name || "Staf";

  try {
    const transactions = await googleSheetsService.getRecentTransactions(
      bCtx.unitConfig.spreadsheetId,
      10,
      "expense"
    );

    if (!transactions || transactions.length === 0) {
      await ctx.reply(
        `🕒 <b>RIWAYAT INPUT BELANJA HARI INI</b>\n` +
          `Unit: <b>${escapeHtml(bCtx.unitConfig.name)}</b>\n\n` +
          `ℹ️ Belum ada transaksi belanja yang tercatat hari ini. Silakan foto nota atau ketik belanjaan Anda.`,
        { parse_mode: "HTML" }
      );
      return;
    }

    const lines: string[] = [
      `🕒 <b>RIWAYAT INPUT BELANJA HARI INI</b>`,
      `Unit: <b>${escapeHtml(bCtx.unitConfig.name)}</b>`,
      `Petugas: <b>${escapeHtml(userName)}</b>`,
      `------------------------------------------`,
    ];

    const keyboard = new InlineKeyboard();

    // Show up to 5 latest expenses
    const recent = transactions.slice(0, 5);
    recent.forEach((t, idx) => {
      lines.push(
        `${idx + 1}. 🏷️ <b>${escapeHtml(t.supplierName || "Toko Pasar")}</b>\n` +
          `   • Nominal: <b>${formatRupiah(t.amount)}</b>\n` +
          `   • Tanggal: ${escapeHtml(t.date || "-")}\n` +
          `   • ID: <code>${escapeHtml(t.transactionId)}</code>`
      );
      keyboard.text(`🚨 Minta Koreksi (${t.transactionId})`, `req_corr:${t.transactionId}`).row();
    });

    lines.push(
      `------------------------------------------`,
      `💡 <i>Jika ada salah catat atau dobel input, sentuh tombol 'Minta Koreksi' di atas agar Ayah dapat menganulirnya.</i>`
    );

    await ctx.reply(lines.join("\n"), {
      parse_mode: "HTML",
      reply_markup: keyboard,
    });
  } catch (err) {
    logger.error({ err }, "Gagal mengambil daftar input belanja mandiri anggota");
    await ctx.reply("❌ Gagal memuat riwayat belanja. Silakan coba sesaat lagi.", { parse_mode: "HTML" });
  }
}

export async function handleCorrectionCallback(bCtx: BotContext, ctx: Context): Promise<void> {
  const queryData = ctx.callbackQuery?.data;
  const userId = ctx.from?.id;
  if (!queryData || !userId) return;

  // 1. Member requests correction prompt
  if (queryData.startsWith("req_corr:")) {
    const trxId = queryData.replace("req_corr:", "");
    const keyboard = new InlineKeyboard()
      .text("🚨 Ya, Kirim ke Ayah", `confirm_req_corr:${trxId}`)
      .row()
      .text("❌ Batal", "cancel_req_corr");

    await ctx.reply(
      `⚠️ <b>Permohonan Koreksi Transaksi</b>\n\n` +
        `Anda akan mengirimkan permohonan ke Telegram Ayah (Admin) untuk membatalkan/menghapus transaksi: <code>${escapeHtml(trxId)}</code>.\n\n` +
        `Kirim sekarang?`,
      {
        parse_mode: "HTML",
        reply_markup: keyboard,
      }
    );
    await ctx.answerCallbackQuery();
    return;
  }

  if (queryData === "cancel_req_corr") {
    await ctx.answerCallbackQuery({ text: "Dibatalkan." });
    await ctx.deleteMessage().catch(() => {});
    return;
  }

  // 2. Member confirms sending request to Admins
  if (queryData.startsWith("confirm_req_corr:")) {
    const trxId = queryData.replace("confirm_req_corr:", "");
    const user = await bCtx.userRepo.getUser(userId);
    const applicantName = user?.first_name || ctx.from?.first_name || "Staf Lapangan";

    const unitAdmins = await bCtx.userRepo.getAdminsForUnit(bCtx.unitConfig.id);
    const adminIds = unitAdmins.map((u) => u.id);

    const ticketText =
      `🚨 <b>PERMOHONAN KOREKSI TRANSAKSI DARI ANGGOTA</b>\n` +
      `Unit: <b>${escapeHtml(bCtx.unitConfig.name)}</b>\n` +
      `Pemohon: <b>${escapeHtml(applicantName)}</b>\n` +
      `ID Transaksi: <code>${escapeHtml(trxId)}</code>\n\n` +
      `<i>Staf melaporkan adanya kesalahan input pada transaksi ini dan meminta agar baris di Google Sheets dihapus untuk diinput ulang.</i>\n\n` +
      `⚡ <b>Tindakan Admin:</b>`;

    const adminKeyboard = new InlineKeyboard()
      .text("🗑️ Setujui Hapus Baris", `admin_corr:del:${trxId}:${userId}`)
      .row()
      .text("❌ Tolak Permohonan", `admin_corr:reject:${trxId}:${userId}`);

    for (const adminId of adminIds) {
      try {
        await ctx.api.sendMessage(adminId, ticketText, {
          parse_mode: "HTML",
          reply_markup: adminKeyboard,
        });
      } catch (err) {
        logger.warn({ err, adminId }, "Gagal meneruskan tiket koreksi ke admin");
      }
    }

    await ctx.answerCallbackQuery({ text: "✅ Permohonan terkirim ke Ayah!" });
    await ctx.editMessageText(
      `✅ <b>Permohonan Koreksi Terkirim ke Ayah</b>\n\n` +
        `Tiket untuk transaksi <code>${escapeHtml(trxId)}</code> telah diteruskan ke Telegram Admin. Mohon tunggu konfirmasi sebelum menginput ulang.`,
      { parse_mode: "HTML" }
    );
    return;
  }

  // 3. Admin decides on correction ticket
  if (queryData.startsWith("admin_corr:")) {
    const isAdmin = await bCtx.userRepo.isAdminOrSuperAdmin(userId);
    if (!isAdmin) {
      await ctx.answerCallbackQuery({ text: "⛔ Akses khusus Admin", show_alert: true });
      return;
    }

    const parts = queryData.split(":");
    const action = parts[1];
    const trxId = parts[2];
    const memberId = Number(parts[3]);

    if (action === "del") {
      try {
        const result = await googleSheetsService.deleteTransactionRow(
          bCtx.unitConfig.spreadsheetId,
          trxId
        );

        if (result.success) {
          await ctx.editMessageText(
            `${ctx.callbackQuery?.message?.text || ""}\n\n` +
              `✅ <b>[PERMOHONAN DISETUJUI: TRANSAKSI TELAH DIHAPUS DARI SHEETS]</b>`,
            { parse_mode: "HTML" }
          );
          await ctx.answerCallbackQuery({ text: "✅ Transaksi berhasil dihapus!" });

          // Notify requesting member
          if (!isNaN(memberId)) {
            try {
              await ctx.api.sendMessage(
                memberId,
                `✅ <b>Permohonan Koreksi Disetujui</b>\n\n` +
                  `Ayah telah menyetujui penghapusan transaksi <code>${escapeHtml(trxId)}</code> dari Google Sheets.\n` +
                  `👉 Silakan input ulang nota yang benar sekarang.`,
                { parse_mode: "HTML" }
              );
            } catch {}
          }
        } else {
          await ctx.answerCallbackQuery({ text: `⚠️ ${result.message}`, show_alert: true });
        }
      } catch (err) {
        logger.error({ err, trxId }, "Gagal memproses persetujuan hapus koreksi");
        await ctx.answerCallbackQuery({ text: "❌ Error saat menghapus.", show_alert: true });
      }
      return;
    }

    if (action === "reject") {
      await ctx.editMessageText(
        `${ctx.callbackQuery?.message?.text || ""}\n\n` +
          `❌ <b>[PERMOHONAN KOREKSI DITOLAK OLEH ADMIN]</b>`,
        { parse_mode: "HTML" }
      );
      await ctx.answerCallbackQuery({ text: "Permohonan ditolak." });

      if (!isNaN(memberId)) {
        try {
          await ctx.api.sendMessage(
            memberId,
            `ℹ️ <b>Permohonan Koreksi Ditolak</b>\n\n` +
              `Permohonan pembatalan transaksi <code>${escapeHtml(trxId)}</code> tidak disetujui oleh Admin. Data tetap tersimpan di Sheets.`,
            { parse_mode: "HTML" }
          );
        } catch {}
      }
      return;
    }
  }
}
