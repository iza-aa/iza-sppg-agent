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
    first_name: "Super Admin",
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

  // If Super Admin, add direct 1-tap role toggle buttons for listed users
  if (isSuperAdmin) {
    for (const a of admins) {
      if (a.id !== PRIMARY_SUPER_ADMIN_ID && a.role !== "super_admin") {
        const displayName = a.first_name || a.username || String(a.id);
        keyboard.text(`🔄 Ubah ke Member: ${displayName}`, `admin_role:ask:${a.id}:member`).row();
      }
    }
    for (const m of members) {
      const displayName = m.first_name || m.username || String(m.id);
      keyboard.text(`⬆️ Promosikan ke Admin: ${displayName}`, `admin_role:ask:${m.id}:admin`).row();
    }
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

  // 1. Buttons for members
  for (const m of unitMembers) {
    const displayName = m.first_name || m.username || String(m.id);
    if (isSuperAdmin) {
      keyboard
        .text(`⬆️ Jadi Admin: ${displayName}`, `admin_role:ask:${m.id}:admin`)
        .text(`🚫 Cabut`, `admin_revoke:ask:${m.id}`)
        .row();
    } else {
      keyboard.text(`🚫 Cabut Staf: ${displayName}`, `admin_revoke:ask:${m.id}`).row();
    }
  }

  // 2. Buttons for unit Admins (ONLY Super Admin can modify or revoke other Admins)
  if (isSuperAdmin) {
    for (const a of unitAdmins) {
      if (a.id !== PRIMARY_SUPER_ADMIN_ID && a.role !== "super_admin") {
        const displayName = a.first_name || a.username || String(a.id);
        keyboard
          .text(`🔄 Jadi Member: ${displayName}`, `admin_role:ask:${a.id}:member`)
          .text(`🚫 Cabut`, `admin_revoke:ask:${a.id}`)
          .row();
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

/**
 * Handles confirmation & execution of user role changes (Admin <-> Member)
 */
export async function handleRoleChangeCallback(bCtx: BotContext, ctx: Context): Promise<void> {
  const queryData = ctx.callbackQuery?.data;
  const userId = ctx.from?.id;
  if (!queryData || !userId) return;

  const isSuperAdmin = await bCtx.userRepo.isSuperAdmin(userId);
  if (!isSuperAdmin) {
    await ctx.answerCallbackQuery({
      text: "⛔ Akses Ditolak: Hanya Super Admin yang dapat mengubah peran pengguna.",
      show_alert: true,
    });
    return;
  }

  if (queryData === "admin_role:cancel") {
    await ctx.answerCallbackQuery({ text: "Dibatalkan." });
    await ctx.deleteMessage().catch(() => {});
    return;
  }

  if (queryData.startsWith("admin_role:ask:")) {
    // Format: admin_role:ask:<targetId>:<targetRole>
    const parts = queryData.split(":");
    const targetId = Number(parts[2]);
    const targetRole = parts[3] as "admin" | "member";

    const targetUser = await bCtx.userRepo.getUser(targetId);
    if (!targetUser) {
      await ctx.answerCallbackQuery({ text: "❌ Pengguna tidak ditemukan.", show_alert: true });
      return;
    }

    const targetName = targetUser.first_name || targetUser.username || String(targetId);
    const uname = targetUser.username ? ` (@${targetUser.username})` : "";
    const currentRoleLabel = targetUser.role === "admin" ? "Admin Operasional" : "Staf Lapangan (Member)";
    const newRoleLabel = targetRole === "admin" ? "Admin Operasional" : "Staf Lapangan (Member)";

    const confirmText =
      targetRole === "member"
        ? `⚠️ <b>KONFIRMASI PENURUNAN PERAN KE MEMBER</b>\n\n` +
          `Apakah Anda yakin ingin mengubah peran pengguna berikut:\n` +
          `• <b>Nama:</b> ${escapeHtml(targetName)}${escapeHtml(uname)}\n` +
          `• <b>Peran Semula:</b> <b>${escapeHtml(currentRoleLabel)}</b>\n` +
          `• <b>Peran Baru:</b> <b>${escapeHtml(newRoleLabel)}</b>\n` +
          `• <b>Telegram ID:</b> <code>${targetId}</code>\n` +
          `• <b>Unit SPPG:</b> ${escapeHtml(targetUser.sppg_assigned_id || bCtx.unitConfig.name)}\n\n` +
          `ℹ️ <b>Perubahan Hak Akses:</b>\n` +
          `• Pengguna <b>tidak lagi dapat</b> melihat Rekap Margin Laba, Cetak Dokumen SPJ (PDF), atau tautan spreadsheet.\n` +
          `• Wewenang beralih khusus untuk <b>input belanja supplier dapur</b> dan riwayat belanja pribadi.`
        : `⬆️ <b>KONFIRMASI PROMOSI PERAN KE ADMIN</b>\n\n` +
          `Apakah Anda yakin ingin mempromosikan pengguna berikut:\n` +
          `• <b>Nama:</b> ${escapeHtml(targetName)}${escapeHtml(uname)}\n` +
          `• <b>Peran Semula:</b> <b>${escapeHtml(currentRoleLabel)}</b>\n` +
          `• <b>Peran Baru:</b> <b>${escapeHtml(newRoleLabel)}</b>\n` +
          `• <b>Telegram ID:</b> <code>${targetId}</code>\n` +
          `• <b>Unit SPPG:</b> ${escapeHtml(targetUser.sppg_assigned_id || bCtx.unitConfig.name)}\n\n` +
          `ℹ️ <b>Perubahan Hak Akses:</b>\n` +
          `• Pengguna akan mendapatkan <b>akses penuh</b> ke Rekap Margin, Cetak PDF SPJ, dan kelola Pagu Surat Pesanan BGN.`;

    const keyboard = new InlineKeyboard()
      .text(
        targetRole === "member" ? "🔄 Ya, Ubah Jadi Member" : "⬆️ Ya, Jadikan Admin",
        `admin_role:confirm:${targetId}:${targetRole}`
      )
      .row()
      .text("❌ Batal", "admin_role:cancel");

    await ctx.editMessageText(confirmText, {
      parse_mode: "HTML",
      reply_markup: keyboard,
    });
    await ctx.answerCallbackQuery();
    return;
  }

  if (queryData.startsWith("admin_role:confirm:")) {
    // Format: admin_role:confirm:<targetId>:<targetRole>
    const parts = queryData.split(":");
    const targetId = Number(parts[2]);
    const targetRole = parts[3] as "admin" | "member";

    const res = await bCtx.userRepo.changeUserRole(targetId, targetRole, userId);
    if (!res.success) {
      await ctx.answerCallbackQuery({ text: `❌ ${res.message}`, show_alert: true });
      return;
    }

    const newRoleLabel = targetRole === "admin" ? "Admin Operasional" : "Staf Lapangan (Member)";
    const successMsg =
      `✅ <b>PERAN PENGGUNA BERHASIL DIPERBARUI!</b>\n\n` +
      `Akun untuk <b>${escapeHtml(res.targetName || String(targetId))}</b> (ID: <code>${targetId}</code>) telah resmi diubah:\n` +
      `• <b>Peran Baru:</b> <b>${escapeHtml(newRoleLabel)}</b>\n` +
      `• <b>Unit:</b> ${escapeHtml(res.sppgAssignedId || bCtx.unitConfig.name)}\n\n` +
      `<i>Notifikasi pembaruan wewenang telah otomatis dikirimkan ke Telegram pengguna bersangkutan.</i>`;

    await ctx.editMessageText(successMsg, { parse_mode: "HTML" });
    await ctx.answerCallbackQuery({ text: `✅ Berhasil diubah ke ${newRoleLabel}!` });

    // Send direct notification to target user
    try {
      if (targetRole === "member") {
        await ctx.api.sendMessage(
          targetId,
          `ℹ️ <b>Pembaruan Hak Akses Akun MBG</b>\n\n` +
            `Halo <b>${escapeHtml(res.targetName || "Pengguna")}</b>, peran akun Anda telah disesuaikan oleh Super Admin menjadi:\n` +
            `🎖️ Peran: <b>Staf Operasional (Member Belanja)</b>\n` +
            `🏢 Unit: <b>${escapeHtml(res.sppgAssignedId || bCtx.unitConfig.name)}</b>\n\n` +
            `<b>Wewenang Akun Anda:</b>\n` +
            `• Mencatat belanja pasar & supplier harian (Teks, Foto Bon/Struk, Voice Note).\n` +
            `• Melihat riwayat belanja pribadi via tombol <code>[🕒 Input Saya Hari Ini]</code>.\n` +
            `• Konsultasi standar gizi dan porsi masakan MBG.\n\n` +
            `<i>Fitur rekap keuangan dan dokumen SPJ kini dikelola oleh Admin Unit.</i>`,
          { parse_mode: "HTML" }
        );
      } else {
        await ctx.api.sendMessage(
          targetId,
          `🎉 <b>Selamat! Peran Akun Ditingkatkan ke Admin</b>\n\n` +
            `Halo <b>${escapeHtml(res.targetName || "Pengguna")}</b>, Anda telah dipromosikan oleh Super Admin menjadi:\n` +
            `🎖️ Peran: <b>Admin Operasional Unit</b>\n` +
            `🏢 Unit: <b>${escapeHtml(res.sppgAssignedId || bCtx.unitConfig.name)}</b>\n\n` +
            `<b>Wewenang Penuh Telah Diaktifkan:</b>\n` +
            `• 📊 Cek Rekap Margin Keuangan (<code>rekap</code>)\n` +
            `• 📄 Cetak Dokumen SPJ Resmi (<code>pdf</code>)\n` +
            `• 📋 Kelola Pagu Surat Pesanan BGN (<code>pagu</code>)\n` +
            `• 🌐 Akses Spreadsheet Dapur (<code>sheets</code>)\n` +
            `• 🎟️ Mengundang Staf Belanja Baru (<code>/invite</code>)\n\n` +
            `<i>Silakan ketik /menu untuk melihat ringkasan navigasi admin.</i>`,
          { parse_mode: "HTML" }
        );
      }
    } catch (notifyErr) {
      logger.debug({ notifyErr, targetId }, "Could not send direct notification to role-changed user");
    }
  }
}

function normalizeRole(str: string): "admin" | "member" | null {
  const s = str.toLowerCase().trim();
  if (s === "admin" || s === "administrator") return "admin";
  if (["member", "anggota", "staf", "staff", "user"].includes(s)) return "member";
  return null;
}

/**
 * Handles /ubahperan command
 * Usage: /ubahperan <telegram_id> <admin|member>
 */
export async function handleRoleChangeCommand(bCtx: BotContext, ctx: Context): Promise<void> {
  const userId = ctx.from?.id;
  if (!userId) return;

  const isSuper = await bCtx.userRepo.isSuperAdmin(userId);
  if (!isSuper) {
    await ctx.reply("⛔ <b>Akses Ditolak</b>: Hanya Super Admin yang dapat mengubah peran pengguna.", {
      parse_mode: "HTML",
    });
    return;
  }

  const rawMatch = ctx.match;
  const rawText = typeof rawMatch === "string" ? rawMatch.trim() : (Array.isArray(rawMatch) ? rawMatch.slice(1).join(" ").trim() : "");
  
  // Filter out filler words: jadi, menjadi, ke, sebagai, peran, role, status
  const tokens = rawText
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((w) => !["jadi", "menjadi", "ke", "sebagai", "peran", "role", "status"].includes(w.toLowerCase()))
    .filter(Boolean);

  let targetId: number | null = null;
  let targetRole: "admin" | "member" | null = null;

  for (const token of tokens) {
    const num = Number(token);
    if (!isNaN(num) && num > 1000) {
      targetId = num;
    } else {
      const parsedRole = normalizeRole(token);
      if (parsedRole) {
        targetRole = parsedRole;
      }
    }
  }

  // If targetId is not a numeric ID yet, check if token matches user display name or username
  if (!targetId && tokens.length > 0) {
    const allUsers = await bCtx.userRepo.getAllUsers();
    for (const u of allUsers) {
      const fullName = (u.first_name || "").toLowerCase();
      const uName = (u.username || "").toLowerCase();
      for (const token of tokens) {
        const lowerToken = token.toLowerCase();
        if (lowerToken.length >= 2 && !normalizeRole(lowerToken) && (fullName.includes(lowerToken) || uName.includes(lowerToken))) {
          targetId = u.id;
          break;
        }
      }
      if (targetId) break;
    }
  }

  if (!targetId || !targetRole) {
    await ctx.reply(
      `🔄 <b>PANDUAN PERINTAH UBAH PERAN PENGGUNA</b>\n\n` +
        `Gunakan perintah ini untuk mengubah peran pengguna antara Admin dan Member.\n\n` +
        `<b>Format:</b>\n` +
        `<code>/ubahperan &lt;Telegram_ID&gt; &lt;admin|member|anggota&gt;</code>\n\n` +
        `<b>Contoh:</b>\n` +
        `• <code>/ubahperan 7123456 member</code> ➔ Jadikan pengguna tersebut sebagai Member\n` +
        `• <code>/ubahperan 7123456 jadi anggota</code> ➔ Jadikan pengguna tersebut sebagai Member\n` +
        `• <code>/ubahperan 7123456 admin</code> ➔ Kembalikan pengguna tersebut sebagai Admin\n\n` +
        `💡 <i>Tip: Anda juga bisa melihat ID dan mengubah peran via tombol interaktif di:</i>\n` +
        `• <code>/users</code> (Direktori Multi-Unit)\n` +
        `• <code>/kelolaanggota</code> (Kelola Unit Ini)`,
      { parse_mode: "HTML" }
    );
    return;
  }

  const res = await bCtx.userRepo.changeUserRole(targetId, targetRole, userId);
  if (!res.success) {
    await ctx.reply(`❌ <b>Gagal Mengubah Peran:</b>\n${escapeHtml(res.message)}`, { parse_mode: "HTML" });
    return;
  }

  const roleLabel = targetRole === "admin" ? "Admin Operasional" : "Staf Lapangan (Member)";
  await ctx.reply(
    `✅ <b>PERAN PENGGUNA BERHASIL DIUBAH!</b>\n\n` +
      `• <b>Pengguna:</b> ${escapeHtml(res.targetName || String(targetId))}\n` +
      `• <b>Telegram ID:</b> <code>${targetId}</code>\n` +
      `• <b>Peran Baru:</b> <b>${escapeHtml(roleLabel)}</b>\n` +
      `• <b>Unit:</b> ${escapeHtml(res.sppgAssignedId || bCtx.unitConfig.name)}\n\n` +
      `<i>Notifikasi wewenang baru telah dikirimkan ke akun Telegram yang bersangkutan.</i>`,
    { parse_mode: "HTML" }
  );

  // Send notification to target user
  try {
    if (targetRole === "member") {
      await ctx.api.sendMessage(
        targetId,
        `ℹ️ <b>Pembaruan Hak Akses Akun MBG</b>\n\n` +
          `Halo <b>${escapeHtml(res.targetName || "Pengguna")}</b>, peran akun Anda telah disesuaikan oleh Super Admin menjadi:\n` +
          `🎖️ Peran: <b>Staf Operasional (Member Belanja)</b>\n` +
          `🏢 Unit: <b>${escapeHtml(res.sppgAssignedId || bCtx.unitConfig.name)}</b>\n\n` +
          `<b>Wewenang Akun Anda:</b>\n` +
          `• Mencatat belanja pasar & supplier harian (Teks, Foto Bon/Struk, Voice Note).\n` +
          `• Melihat riwayat belanja pribadi via tombol <code>[🕒 Input Saya Hari Ini]</code>.\n` +
          `• Konsultasi standar gizi dan porsi masakan MBG.\n\n` +
          `<i>Fitur rekap keuangan dan dokumen SPJ kini dikelola oleh Admin Unit.</i>`,
        { parse_mode: "HTML" }
      );
    } else {
      await ctx.api.sendMessage(
        targetId,
        `🎉 <b>Selamat! Peran Akun Ditingkatkan ke Admin</b>\n\n` +
          `Halo <b>${escapeHtml(res.targetName || "Pengguna")}</b>, Anda telah dipromosikan oleh Super Admin menjadi:\n` +
          `🎖️ Peran: <b>Admin Operasional Unit</b>\n` +
          `🏢 Unit: <b>${escapeHtml(res.sppgAssignedId || bCtx.unitConfig.name)}</b>\n\n` +
          `<b>Wewenang Penuh Telah Diaktifkan:</b>\n` +
          `• 📊 Cek Rekap Margin Keuangan (<code>rekap</code>)\n` +
          `• 📄 Cetak Dokumen SPJ Resmi (<code>pdf</code>)\n` +
          `• 📋 Kelola Pagu Surat Pesanan BGN (<code>pagu</code>)\n` +
          `• 🌐 Akses Spreadsheet Dapur (<code>sheets</code>)\n` +
          `• 🎟️ Mengundang Staf Belanja Baru (<code>/invite</code>)\n\n` +
          `<i>Silakan ketik /menu untuk melihat ringkasan navigasi admin.</i>`,
        { parse_mode: "HTML" }
      );
    }
  } catch (notifyErr) {
    logger.debug({ notifyErr, targetId }, "Could not send direct notification to role-changed user");
  }
}

