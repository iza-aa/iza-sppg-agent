import { Context, InlineKeyboard } from "grammy";
import { BotContext } from "../types/bot-context.js";
import { escapeHtml } from "../formatter.js";
import { logger } from "../../utils/logger.js";

export async function handleRevokeMemberCommand(bCtx: BotContext, ctx: Context): Promise<void> {
  const userId = ctx.from?.id;
  if (!userId) return;

  const isAdmin = await bCtx.userRepo.isAdminOrSuperAdmin(userId);
  if (!isAdmin) {
    await ctx.reply("⛔ <b>Akses Ditolak</b>: Fitur kelola staf hanya dapat diakses oleh Admin atau Super Admin.", {
      parse_mode: "HTML",
    });
    return;
  }

  const members = await bCtx.userRepo.getMembersForUnit(bCtx.unitConfig.id);

  if (!members || members.length === 0) {
    const emptyKb = new InlineKeyboard()
      .text("➕ Undang Staf Baru", "qa:geninvite:member")
      .text("❌ Tutup", "admin_revoke:cancel");

    await ctx.reply(
      `👥 <b>DAFTAR & KELOLA STAF LAPANGAN (MEMBER)</b>\n` +
        `Unit: <b>${escapeHtml(bCtx.unitConfig.name)}</b>\n\n` +
        `ℹ️ Belum ada akun staf lapangan (member) aktif yang terdaftar di unit ini.\n\n` +
        `Tekan tombol di bawah atau ketik <code>/invite [Nama] member</code> untuk mendaftarkan staf baru.`,
      {
        parse_mode: "HTML",
        reply_markup: emptyKb,
      }
    );
    return;
  }

  const lines: string[] = [
    `👥 <b>DAFTAR STAF LAPANGAN (MEMBER) AKTIF</b>`,
    `Unit: <b>${escapeHtml(bCtx.unitConfig.name)}</b>`,
    `Total: <b>${members.length} Staf Terdaftar</b>`,
    `------------------------------------------`,
    `Berikut akun staf operasional aktif di unit ini:\n`,
  ];

  members.forEach((m, idx) => {
    const displayName = m.first_name || m.username || String(m.id);
    const usernameTag = m.username ? ` (@${m.username})` : "";
    lines.push(`${idx + 1}. 👤 <b>${escapeHtml(displayName)}</b>${escapeHtml(usernameTag)} — ID: <code>${m.id}</code>`);
  });

  lines.push(
    `\n------------------------------------------`,
    `• Sentuh tombol <b>[🚫 Cabut: ...]</b> untuk menonaktifkan staf.`,
    `• Sentuh <b>[➕ Undang Staf Baru]</b> untuk mendaftarkan staf baru.`
  );

  const keyboard = new InlineKeyboard();
  for (const m of members) {
    const displayName = m.first_name || m.username || String(m.id);
    keyboard.text(`🚫 Cabut: ${displayName}`, `admin_revoke:ask:${m.id}`).row();
  }
  keyboard.text("➕ Undang Staf Baru", "qa:geninvite:member").text("❌ Tutup", "admin_revoke:cancel");

  await ctx.reply(lines.join("\n"), {
    parse_mode: "HTML",
    reply_markup: keyboard,
  });
}

export async function handleRevokeMemberCallback(bCtx: BotContext, ctx: Context): Promise<void> {
  const queryData = ctx.callbackQuery?.data;
  const userId = ctx.from?.id;
  if (!queryData || !userId) return;

  const isAdmin = await bCtx.userRepo.isAdminOrSuperAdmin(userId);
  if (!isAdmin) {
    await ctx.answerCallbackQuery({ text: "⛔ Tindakan khusus Admin", show_alert: true });
    return;
  }

  if (queryData === "admin_revoke:cancel") {
    await ctx.answerCallbackQuery({ text: "Dibatalkan." });
    await ctx.deleteMessage().catch(() => {});
    return;
  }

  if (queryData.startsWith("admin_revoke:ask:")) {
    const targetId = Number(queryData.replace("admin_revoke:ask:", ""));
    const targetUser = await bCtx.userRepo.getUser(targetId);
    const targetName = targetUser?.first_name || targetUser?.username || String(targetId);

    const keyboard = new InlineKeyboard()
      .text("🚫 Ya, Cabut Akses", `admin_revoke:confirm:${targetId}`)
      .row()
      .text("❌ Batal", "admin_revoke:cancel");

    await ctx.editMessageText(
      `⚠️ <b>KONFIRMASI CABUT AKSES ANGGOTA</b>\n\n` +
        `Apakah Anda yakin ingin menonaktifkan akses untuk:\n` +
        `• <b>Nama:</b> ${escapeHtml(targetName)}\n` +
        `• <b>Telegram ID:</b> <code>${targetId}</code>\n` +
        `• <b>Unit:</b> ${escapeHtml(bCtx.unitConfig.name)}\n\n` +
        `<i>Setelah dicabut, akun ini tidak akan dapat lagi mengakses bot maupun mencatat nota apapun.</i>`,
      {
        parse_mode: "HTML",
        reply_markup: keyboard,
      }
    );
    await ctx.answerCallbackQuery();
    return;
  }

  if (queryData.startsWith("admin_revoke:confirm:")) {
    const targetId = Number(queryData.replace("admin_revoke:confirm:", ""));
    const res = await bCtx.userRepo.revokeMemberAccess(targetId, userId);

    if (res.success) {
      await ctx.editMessageText(
        `✅ <b>AKSES ANGGOTA TELAH DICABUT</b>\n\n` +
          `Hak akses untuk <b>${escapeHtml(res.targetName || String(targetId))}</b> (ID: <code>${targetId}</code>) telah berhasil dinonaktifkan dari unit <b>${escapeHtml(bCtx.unitConfig.name)}</b>.`,
        { parse_mode: "HTML" }
      );
      await ctx.answerCallbackQuery({ text: "✅ Akses anggota berhasil dicabut!" });

      // Notify the revoked member
      try {
        await ctx.api.sendMessage(
          targetId,
          `⛔ <b>Akses Dinonaktifkan</b>\n\n` +
            `Hak akses akun Anda ke bot asisten operasional <b>${escapeHtml(bCtx.unitConfig.name)}</b> telah dinonaktifkan oleh Admin.\n` +
            `Jika ini merupakan kekeliruan, silakan hubungi penanggung jawab SPPG Anda.`,
          { parse_mode: "HTML" }
        );
      } catch (notifyErr) {
        logger.debug({ notifyErr, targetId }, "Could not send direct notification to revoked member");
      }
    } else {
      await ctx.answerCallbackQuery({ text: `❌ ${res.message}`, show_alert: true });
    }
  }
}
