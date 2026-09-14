import { Context, InlineKeyboard } from "grammy";
import { BotContext } from "../types/bot-context.js";
import { escapeHtml } from "../formatter.js";
import { getEnabledSppgUnits, getSppgUnitById } from "../../../config/sppg.config.js";
import { logger } from "../../utils/logger.js";
import { PRIMARY_SUPER_ADMIN_ID } from "../../db/repositories/user.repository.js";

/**
 * Multi-Unit Global User Directory (Khusus Super Admin & Admin)
 * Menampilkan seluruh Super Admin, Admin Unit, dan Member yang terdaftar di sistem.
 */
export async function handleListUsersCommand(bCtx: BotContext, ctx: Context): Promise<void> {
  const userId = ctx.from?.id;
  if (!userId) return;

  const isAdmin = await bCtx.userRepo.isAdminOrSuperAdmin(userId);
  if (!isAdmin) {
    await ctx.reply("⛔ <b>Akses Ditolak</b>: Direktori pengguna hanya dapat diakses oleh Admin atau Super Admin.", {
      parse_mode: "HTML",
    });
    return;
  }

  const isSuperAdmin = await bCtx.userRepo.isSuperAdmin(userId);
  const allUsers = await bCtx.userRepo.getAllUsers();
  const allUnits = getEnabledSppgUnits();

  // Pastikan Primary Super Admin selalu ada di list
  const usersMap = new Map<number, any>();
  usersMap.set(PRIMARY_SUPER_ADMIN_ID, {
    id: PRIMARY_SUPER_ADMIN_ID,
    username: "REDACTED",
    first_name: "Heizaaa",
    role: "super_admin",
    status: "active",
  });

  for (const u of allUsers) {
    usersMap.set(u.id, u);
  }

  const usersList = Array.from(usersMap.values());
  const superAdmins = usersList.filter((u) => u.role === "super_admin");
  const admins = usersList.filter((u) => u.role === "admin");
  const members = usersList.filter((u) => u.role === "member");

  const lines: string[] = [
    `👥 <b>DIREKTORI PENGGUNA TERDAFTAR (MULTI-UNIT)</b>`,
    `Unit Saat Ini: <b>${escapeHtml(bCtx.unitConfig.name)}</b>`,
    `------------------------------------------`,
    `👑 <b>SUPER ADMIN (OWNER):</b>`,
  ];

  for (const sa of superAdmins) {
    const uname = sa.username ? ` (@${sa.username})` : "";
    lines.push(`• 👤 <b>${escapeHtml(sa.first_name || sa.username || String(sa.id))}</b>${escapeHtml(uname)} — ID: <code>${sa.id}</code>`);
  }

  lines.push(`\n👨‍💼 <b>ADMIN OPERASIONAL UNIT:</b>`);
  if (admins.length === 0) {
    lines.push(`• <i>Belum ada admin operasional terdaftar</i>`);
  } else {
    for (const a of admins) {
      const uname = a.username ? ` (@${a.username})` : "";
      const unitObj = a.sppg_assigned_id ? getSppgUnitById(a.sppg_assigned_id) : null;
      const unitLabel = unitObj ? unitObj.name : (a.sppg_assigned_id || "Semua Unit");
      lines.push(`• 👤 <b>${escapeHtml(a.first_name || a.username || String(a.id))}</b>${escapeHtml(uname)}\n   └ Unit: <b>${escapeHtml(unitLabel)}</b> | ID: <code>${a.id}</code>`);
    }
  }

  lines.push(`\n🧑‍🍳 <b>STAF LAPANGAN (MEMBER):</b>`);
  if (members.length === 0) {
    lines.push(`• <i>Belum ada staf lapangan terdaftar di unit manapun</i>`);
  } else {
    for (const m of members) {
      const uname = m.username ? ` (@${m.username})` : "";
      const unitObj = m.sppg_assigned_id ? getSppgUnitById(m.sppg_assigned_id) : null;
      const unitLabel = unitObj ? unitObj.name : (m.sppg_assigned_id || "-");
      lines.push(`• 👤 <b>${escapeHtml(m.first_name || m.username || String(m.id))}</b>${escapeHtml(uname)}\n   └ Unit: <b>${escapeHtml(unitLabel)}</b> | ID: <code>${m.id}</code>`);
    }
  }

  lines.push(
    `------------------------------------------`,
    `Total: <b>${usersList.length} Pengguna Aktif</b>`
  );

  const keyboard = new InlineKeyboard();
  if (isSuperAdmin) {
    keyboard.text("👨‍💼 Undang Admin", "qa:geninvite:admin");
  }
  keyboard.text("🧑‍🍳 Undang Member", "qa:geninvite:member").row();
  keyboard.text("👥 Kelola Akses Unit Ini", "qa:manage_members").row();
  keyboard.text("❌ Tutup", "admin_revoke:cancel");

  await ctx.reply(lines.join("\n"), {
    parse_mode: "HTML",
    reply_markup: keyboard,
  });
}

/**
 * Unit-Level Member & Admin Access Management
 * Menampilkan daftar staf lapangan dan admin untuk unit ini dengan tombol pencabutan hak akses.
 */
export async function handleRevokeMemberCommand(bCtx: BotContext, ctx: Context): Promise<void> {
  const userId = ctx.from?.id;
  if (!userId) return;

  const isAdmin = await bCtx.userRepo.isAdminOrSuperAdmin(userId);
  if (!isAdmin) {
    await ctx.reply("⛔ <b>Akses Ditolak</b>: Fitur kelola pengguna hanya dapat diakses oleh Admin atau Super Admin.", {
      parse_mode: "HTML",
    });
    return;
  }

  const isSuperAdmin = await bCtx.userRepo.isSuperAdmin(userId);
  const unitAdmins = await bCtx.userRepo.getAdminsForUnit(bCtx.unitConfig.id);
  const unitMembers = await bCtx.userRepo.getMembersForUnit(bCtx.unitConfig.id);

  const totalUsersInUnit = unitAdmins.length + unitMembers.length;

  const lines: string[] = [
    `👥 <b>DAFTAR & KELOLA PENGGUNA UNIT</b>`,
    `Unit: <b>${escapeHtml(bCtx.unitConfig.name)}</b>`,
    `------------------------------------------`,
    `👨‍💼 <b>ADMIN UNIT INI:</b>`,
  ];

  for (const a of unitAdmins) {
    const isOwner = a.id === PRIMARY_SUPER_ADMIN_ID || a.role === "super_admin";
    const roleBadge = isOwner ? "👑 Super Admin (Owner)" : "👨‍💼 Admin Operasional";
    const uname = a.username ? ` (@${a.username})` : "";
    lines.push(`• 👤 <b>${escapeHtml(a.first_name || a.username || String(a.id))}</b>${escapeHtml(uname)}\n   └ ${roleBadge} | ID: <code>${a.id}</code>`);
  }

  lines.push(`\n🧑‍🍳 <b>STAF LAPANGAN (MEMBER):</b>`);
  if (unitMembers.length === 0) {
    lines.push(`• <i>Belum ada akun staf lapangan aktif di unit ini.</i>`);
  } else {
    for (let i = 0; i < unitMembers.length; i++) {
      const m = unitMembers[i];
      const uname = m.username ? ` (@${m.username})` : "";
      lines.push(`${i + 1}. 👤 <b>${escapeHtml(m.first_name || m.username || String(m.id))}</b>${escapeHtml(uname)} — ID: <code>${m.id}</code>`);
    }
  }

  lines.push(
    `------------------------------------------`,
    `Total: <b>${totalUsersInUnit} Pengguna Terdaftar di Unit Ini</b>`
  );

  const keyboard = new InlineKeyboard();

  // 1. Buttons to revoke members (both Super Admin & Admin can revoke members)
  for (const m of unitMembers) {
    const displayName = m.first_name || m.username || String(m.id);
    keyboard.text(`🚫 Cabut Staf: ${displayName}`, `admin_revoke:ask:${m.id}`).row();
  }

  // 2. Buttons to revoke unit Admins (ONLY Super Admin can revoke other Admins)
  if (isSuperAdmin) {
    for (const a of unitAdmins) {
      if (a.id !== PRIMARY_SUPER_ADMIN_ID && a.role !== "super_admin") {
        const displayName = a.first_name || a.username || String(a.id);
        keyboard.text(`🚫 Cabut Admin: ${displayName}`, `admin_revoke:ask:${a.id}`).row();
      }
    }
  }

  // 3. Navigation & Actions
  if (isSuperAdmin) {
    keyboard.text("🌐 Direktori Semua Unit", "qa:list_all_users").row();
    keyboard.text("👨‍💼 Undang Admin", "qa:geninvite:admin");
  }
  keyboard.text("🧑‍🍳 Undang Member", "qa:geninvite:member").row();
  keyboard.text("❌ Tutup", "admin_revoke:cancel");

  await ctx.reply(lines.join("\n"), {
    parse_mode: "HTML",
    reply_markup: keyboard,
  });
}

/**
 * Handles confirmation & execution of user revocation callbacks
 */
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
    const targetRoleLabel = targetUser?.role === "admin" ? "Admin Operasional" : "Staf Lapangan (Member)";

    const keyboard = new InlineKeyboard()
      .text("🚫 Ya, Cabut Akses", `admin_revoke:confirm:${targetId}`)
      .row()
      .text("❌ Batal", "admin_revoke:cancel");

    await ctx.editMessageText(
      `⚠️ <b>KONFIRMASI CABUT HAK AKSES PENGGUNA</b>\n\n` +
        `Apakah Anda yakin ingin menonaktifkan akun untuk:\n` +
        `• <b>Nama:</b> ${escapeHtml(targetName)}\n` +
        `• <b>Peran:</b> ${escapeHtml(targetRoleLabel)}\n` +
        `• <b>Telegram ID:</b> <code>${targetId}</code>\n` +
        `• <b>Unit:</b> ${escapeHtml(bCtx.unitConfig.name)}\n\n` +
        `<i>Setelah dicabut, akun ini tidak akan dapat lagi mengakses bot maupun sistem pencatatan MBG.</i>`,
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
    const res = await bCtx.userRepo.revokeUserAccess(targetId, userId);

    if (res.success) {
      const roleLabel = res.targetRole === "admin" ? "Admin" : "Anggota/Staf";
      await ctx.editMessageText(
        `✅ <b>AKSES ${roleLabel.toUpperCase()} TELAH DICABUT</b>\n\n` +
          `Hak akses untuk <b>${escapeHtml(res.targetName || String(targetId))}</b> (ID: <code>${targetId}</code>) telah berhasil dinonaktifkan dari unit <b>${escapeHtml(bCtx.unitConfig.name)}</b>.`,
        { parse_mode: "HTML" }
      );
      await ctx.answerCallbackQuery({ text: `✅ Akses ${roleLabel} berhasil dicabut!` });

      // Notify the revoked user
      try {
        await ctx.api.sendMessage(
          targetId,
          `⛔ <b>Akses Dinonaktifkan</b>\n\n` +
            `Hak akses akun Anda ke bot asisten operasional <b>${escapeHtml(bCtx.unitConfig.name)}</b> telah dinonaktifkan oleh Penanggung Jawab / Super Admin.\n` +
            `Jika ini merupakan kekeliruan, silakan hubungi penanggung jawab SPPG Anda.`,
          { parse_mode: "HTML" }
        );
      } catch (notifyErr) {
        logger.debug({ notifyErr, targetId }, "Could not send direct notification to revoked user");
      }
    } else {
      await ctx.answerCallbackQuery({ text: `❌ ${res.message}`, show_alert: true });
    }
  }
}
