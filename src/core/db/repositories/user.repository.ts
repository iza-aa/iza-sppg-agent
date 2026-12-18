import { SupabaseClient } from "@supabase/supabase-js";
import { env } from "../../../config/env.js";
import { logger } from "../../utils/logger.js";

// ID Telegram pemilik bot dibaca dari environment agar tidak tertulis di repo.
export const PRIMARY_SUPER_ADMIN_ID = env.PRIMARY_SUPER_ADMIN_ID;

export interface SppgUser {
  id: number;
  username?: string;
  first_name?: string;
  last_name?: string;
  role: "super_admin" | "admin" | "member";
  status: "active" | "pending" | "blocked";
  sppg_assigned_id?: string;
}

export interface SppgInvite {
  code: string;
  name: string;
  role: "super_admin" | "admin" | "member";
  sppg_assigned_id: string;
  created_by: number;
  expires_at: string;
  claimed_by?: number;
  claimed_at?: string;
}

export class UserRepository {
  private allowedIdsSet: Set<number> = new Set([PRIMARY_SUPER_ADMIN_ID]);
  private superAdminIdsSet: Set<number> = new Set([PRIMARY_SUPER_ADMIN_ID]);
  private activeInvites = new Map<string, SppgInvite>();
  private cachedUsers = new Map<number, SppgUser>();

  constructor(private supabase: SupabaseClient) {
    if (env.ALLOWED_TELEGRAM_USER_IDS) {
      env.ALLOWED_TELEGRAM_USER_IDS.split(",")
        .map((s) => s.trim())
        .filter((s) => s.length > 0)
        .forEach((numStr) => {
          const id = Number(numStr);
          if (!isNaN(id)) {
            this.allowedIdsSet.add(id);
            this.superAdminIdsSet.add(id);
          }
        });
    }
  }

  async isAllowed(telegramUserId: number): Promise<boolean> {
    // 1. Primary super admin & env whitelist always allowed
    if (this.allowedIdsSet.has(telegramUserId)) {
      return true;
    }

    // 2. Check database table sppg_users
    try {
      const { data, error } = await this.supabase
        .from("sppg_users")
        .select("status")
        .eq("id", telegramUserId)
        .single();

      if (error || !data) return false;
      const isOk = data.status === "active";
      if (isOk) {
        this.allowedIdsSet.add(telegramUserId);
      }
      return isOk;
    } catch (err) {
      logger.warn({ err, telegramUserId }, "Error checking user whitelist in database");
      return false;
    }
  }

  async isSuperAdmin(telegramUserId: number): Promise<boolean> {
    const user = await this.getUser(telegramUserId);
    if (user) {
      return user.role === "super_admin" && user.status === "active";
    }

    if (this.superAdminIdsSet.has(telegramUserId)) {
      return true;
    }

    return false;
  }

  async isAdminOrSuperAdmin(telegramUserId: number): Promise<boolean> {
    if (await this.isSuperAdmin(telegramUserId)) return true;

    try {
      const { data } = await this.supabase
        .from("sppg_users")
        .select("role, status")
        .eq("id", telegramUserId)
        .single();

      return data?.status === "active" && (data.role === "admin" || data.role === "super_admin");
    } catch {
      return false;
    }
  }

  async getAdminsForUnit(sppgAssignedId: string): Promise<SppgUser[]> {
    const adminMap = new Map<number, SppgUser>();

    // 1. Include PRIMARY_SUPER_ADMIN_ID if admin or super_admin
    const primaryAdmin = await this.getUser(PRIMARY_SUPER_ADMIN_ID);
    if (primaryAdmin && (primaryAdmin.role === "super_admin" || primaryAdmin.role === "admin")) {
      adminMap.set(PRIMARY_SUPER_ADMIN_ID, primaryAdmin);
    }

    // 2. Fetch admins & super_admins from database
    try {
      const { data, error } = await this.supabase
        .from("sppg_users")
        .select("*")
        .eq("status", "active")
        .in("role", ["admin", "super_admin"]);

      if (!error && data) {
        for (const row of data) {
          if (row.role === "super_admin" || row.sppg_assigned_id === sppgAssignedId) {
            adminMap.set(row.id, row as SppgUser);
          }
        }
      }
    } catch (err) {
      logger.debug({ err, sppgAssignedId }, "Error querying unit admins from Supabase");
    }

    // Fallback: If no unit admins found in DB, default to PRIMARY_SUPER_ADMIN_ID so alerts are never lost
    if (adminMap.size === 0) {
      const fallbackUser = (await this.getUser(PRIMARY_SUPER_ADMIN_ID)) || {
        id: PRIMARY_SUPER_ADMIN_ID,
        role: "super_admin",
        status: "active",
        first_name: "Super Admin",
      };
      adminMap.set(PRIMARY_SUPER_ADMIN_ID, fallbackUser as SppgUser);
    }

    return Array.from(adminMap.values());
  }

  async getMembersForUnit(sppgAssignedId: string): Promise<SppgUser[]> {
    try {
      const { data, error } = await this.supabase
        .from("sppg_users")
        .select("*")
        .eq("status", "active")
        .eq("role", "member")
        .eq("sppg_assigned_id", sppgAssignedId);

      if (error || !data) return [];
      return data as SppgUser[];
    } catch {
      return [];
    }
  }

  async getAllUsers(): Promise<SppgUser[]> {
    try {
      const { data, error } = await this.supabase
        .from("sppg_users")
        .select("*")
        .eq("status", "active")
        .order("created_at", { ascending: true });

      if (error || !data) return [];
      return data as SppgUser[];
    } catch (err) {
      logger.error({ err }, "Error fetching all users from Supabase");
      return [];
    }
  }

  async getUsersForUnit(sppgAssignedId: string): Promise<SppgUser[]> {
    try {
      const { data, error } = await this.supabase
        .from("sppg_users")
        .select("*")
        .eq("status", "active")
        .or(`sppg_assigned_id.eq.${sppgAssignedId},role.eq.super_admin`)
        .order("created_at", { ascending: true });

      if (error || !data) return [];
      return data as SppgUser[];
    } catch (err) {
      logger.error({ err, sppgAssignedId }, "Error fetching users for unit from Supabase");
      return [];
    }
  }

  async revokeUserAccess(
    targetUserId: number,
    callerUserId: number
  ): Promise<{ success: boolean; message: string; targetName?: string; targetRole?: string }> {
    const callerIsSuperAdmin = await this.isSuperAdmin(callerUserId);
    const callerIsAdmin = await this.isAdminOrSuperAdmin(callerUserId);
    if (!callerIsAdmin) {
      return { success: false, message: "Akses ditolak: Hanya Admin/Super Admin yang dapat mencabut akses pengguna." };
    }

    // Safety check: Cannot revoke primary super admin or any super admin
    if (targetUserId === PRIMARY_SUPER_ADMIN_ID || (await this.isSuperAdmin(targetUserId))) {
      return { success: false, message: "Akses ditolak: Tidak dapat mencabut akses Super Admin." };
    }

    const targetUser = await this.getUser(targetUserId);
    if (!targetUser) {
      return { success: false, message: "Pengguna tidak ditemukan." };
    }

    // Regular admin can ONLY revoke member; only Super Admin can revoke other Admins
    if (!callerIsSuperAdmin && targetUser.role !== "member") {
      return { success: false, message: "Akses ditolak: Hanya Super Admin yang dapat mencabut akun Admin lain." };
    }

    // Immediately remove from memory sets
    this.allowedIdsSet.delete(targetUserId);
    this.cachedUsers.delete(targetUserId);

    try {
      await this.supabase
        .from("sppg_users")
        .update({ status: "blocked", updated_at: new Date().toISOString() })
        .eq("id", targetUserId);

      const roleLabel = targetUser.role === "admin" ? "Admin" : "Member";
      return {
        success: true,
        message: `Akses untuk ${targetUser.first_name || targetUser.username || targetUserId} (${roleLabel}) berhasil dicabut.`,
        targetName: targetUser.first_name || targetUser.username || String(targetUserId),
        targetRole: targetUser.role,
      };
    } catch (err) {
      logger.error({ err, targetUserId }, "Error revoking user access in Supabase");
      return { success: false, message: "Gagal memperbarui status pengguna di database." };
    }
  }

  async revokeMemberAccess(
    targetUserId: number,
    callerUserId: number
  ): Promise<{ success: boolean; message: string; targetName?: string }> {
    return this.revokeUserAccess(targetUserId, callerUserId);
  }

  async changeUserRole(
    targetUserId: number,
    newRole: "admin" | "member",
    callerUserId: number
  ): Promise<{
    success: boolean;
    message: string;
    targetName?: string;
    previousRole?: "super_admin" | "admin" | "member";
    newRole?: "admin" | "member";
    sppgAssignedId?: string;
  }> {
    const callerIsSuperAdmin = await this.isSuperAdmin(callerUserId);
    if (!callerIsSuperAdmin) {
      return { success: false, message: "Akses ditolak: Hanya Super Admin yang dapat mengubah peran pengguna." };
    }

    // Protection: Super Admin role cannot be changed
    if (targetUserId === PRIMARY_SUPER_ADMIN_ID || (await this.isSuperAdmin(targetUserId))) {
      return { success: false, message: "Akses ditolak: Peran Super Admin tidak dapat diubah." };
    }

    const targetUser = await this.getUser(targetUserId);
    if (!targetUser) {
      return { success: false, message: "Pengguna tidak ditemukan." };
    }

    if (targetUser.role === newRole) {
      const currentRoleLabel = newRole === "admin" ? "Admin Operasional" : "Staf Lapangan (Member)";
      return { success: false, message: `Pengguna sudah berstatus sebagai ${currentRoleLabel}.` };
    }

    const previousRole = targetUser.role;
    const targetName = targetUser.first_name || targetUser.username || String(targetUserId);

    // Update in-memory cache and whitelist sets immediately
    const updatedUser: SppgUser = {
      ...targetUser,
      role: newRole,
      status: "active",
    };
    this.cachedUsers.set(targetUserId, updatedUser);
    this.allowedIdsSet.add(targetUserId);
    if (newRole === "member") {
      this.superAdminIdsSet.delete(targetUserId);
    }

    try {
      await this.supabase
        .from("sppg_users")
        .update({ role: newRole, status: "active", updated_at: new Date().toISOString() })
        .eq("id", targetUserId);

      const newRoleLabel = newRole === "admin" ? "Admin Operasional" : "Staf Lapangan (Member)";
      return {
        success: true,
        message: `Peran untuk ${targetName} berhasil diubah menjadi ${newRoleLabel}.`,
        targetName,
        previousRole,
        newRole,
        sppgAssignedId: targetUser.sppg_assigned_id,
      };
    } catch (err) {
      logger.error({ err, targetUserId, newRole }, "Error updating user role in Supabase");
      // Revert cache if DB update fails
      this.cachedUsers.set(targetUserId, targetUser);
      return { success: false, message: "Gagal memperbarui peran pengguna di database." };
    }
  }

  async getUser(telegramUserId: number): Promise<SppgUser | null> {
    if (this.cachedUsers.has(telegramUserId)) {
      return this.cachedUsers.get(telegramUserId)!;
    }

    try {
      const { data } = await this.supabase
        .from("sppg_users")
        .select("*")
        .eq("id", telegramUserId)
        .single();

      if (data) {
        const u = data as SppgUser;
        this.cachedUsers.set(telegramUserId, u);
        return u;
      }
    } catch (err) {
      logger.debug({ err, telegramUserId }, "Error fetching user from database");
    }

    if (telegramUserId === PRIMARY_SUPER_ADMIN_ID) {
      // Pemilik dikenali sebagai Super Admin meski barisnya belum ada di database.
      return {
        id: PRIMARY_SUPER_ADMIN_ID,
        first_name: "Super Admin",
        role: "super_admin",
        status: "active",
      };
    }

    return null;
  }

  async upsertUser(user: Partial<SppgUser> & { id: number }): Promise<void> {
    this.allowedIdsSet.add(user.id);
    if (user.role === "super_admin") {
      this.superAdminIdsSet.add(user.id);
    }

    const cached: SppgUser = {
      id: user.id,
      username: user.username,
      first_name: user.first_name,
      last_name: user.last_name,
      role: user.role || "member",
      status: user.status || "active",
      sppg_assigned_id: user.sppg_assigned_id || "sppg_patila",
    };
    this.cachedUsers.set(user.id, cached);

    try {
      await this.supabase.from("sppg_users").upsert({
        id: user.id,
        username: user.username,
        first_name: user.first_name,
        last_name: user.last_name,
        role: user.role || "member",
        status: user.status || "active",
        sppg_assigned_id: user.sppg_assigned_id || "sppg_patila",
        updated_at: new Date().toISOString(),
      });
    } catch (err) {
      logger.warn({ err }, "Could not upsert user to Supabase (stored in memory cache)");
    }
  }

  async createInvite(params: {
    code: string;
    name: string;
    role: "super_admin" | "admin" | "member";
    sppg_assigned_id: string;
    created_by: number;
    ttlMinutes?: number;
  }): Promise<SppgInvite> {
    const expiresAt = new Date(Date.now() + (params.ttlMinutes || 15) * 60 * 1000).toISOString();
    const invite: SppgInvite = {
      code: params.code,
      name: params.name,
      role: params.role,
      sppg_assigned_id: params.sppg_assigned_id,
      created_by: params.created_by,
      expires_at: expiresAt,
    };

    // Store in memory
    this.activeInvites.set(invite.code, invite);

    // Try storing in Supabase
    try {
      await this.supabase.from("sppg_invites").upsert({
        code: invite.code,
        name: invite.name,
        role: invite.role,
        sppg_assigned_id: invite.sppg_assigned_id,
        created_by: invite.created_by,
        expires_at: invite.expires_at,
      });
    } catch (err) {
      logger.debug({ err, code: invite.code }, "Persisting invite to Supabase failed (using in-memory store)");
    }

    return invite;
  }

  async getInvite(code: string): Promise<SppgInvite | null> {
    // 1. Check in-memory
    const memInvite = this.activeInvites.get(code);
    if (memInvite) {
      return memInvite;
    }

    // 2. Check Supabase
    try {
      const { data } = await this.supabase
        .from("sppg_invites")
        .select("*")
        .eq("code", code)
        .is("claimed_by", null)
        .single();

      if (data) {
        return data as SppgInvite;
      }
    } catch (err) {
      logger.debug({ err, code }, "Error fetching invite from Supabase");
    }

    return null;
  }

  async claimInvite(
    code: string,
    telegramUser: { id: number; username?: string; first_name?: string; last_name?: string }
  ): Promise<{ user: SppgUser; invite: SppgInvite } | null> {
    const invite = await this.getInvite(code);
    if (!invite) return null;

    // Check expiration
    if (new Date(invite.expires_at).getTime() < Date.now()) {
      this.activeInvites.delete(code);
      return null;
    }

    // Create / activate user: display name is taken directly from Telegram account profile
    const displayName =
      [telegramUser.first_name, telegramUser.last_name].filter(Boolean).join(" ").trim() ||
      telegramUser.first_name ||
      telegramUser.username ||
      invite.name ||
      "Pengguna";

    const newUser: SppgUser = {
      id: telegramUser.id,
      username: telegramUser.username,
      first_name: displayName,
      last_name: telegramUser.last_name,
      role: invite.role,
      status: "active",
      sppg_assigned_id: invite.sppg_assigned_id,
    };

    await this.upsertUser(newUser);

    // Mark claimed
    invite.claimed_by = telegramUser.id;
    invite.claimed_at = new Date().toISOString();
    this.activeInvites.delete(code);

    try {
      await this.supabase
        .from("sppg_invites")
        .update({ claimed_by: telegramUser.id, claimed_at: invite.claimed_at })
        .eq("code", code);
    } catch (err) {
      logger.debug({ err, code }, "Error updating claimed invite in Supabase");
    }

    return { user: newUser, invite };
  }
}
