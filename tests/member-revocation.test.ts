import { describe, it, expect, vi } from "vitest";
import { UserRepository, PRIMARY_SUPER_ADMIN_ID } from "../src/core/db/repositories/user.repository.js";

describe("Member Revocation", () => {
  // ID pemilik berasal dari environment (nilai dummy di tests/setup-env.ts), bukan dari angka yang ditulis di sini.
  const OWNER_ID = PRIMARY_SUPER_ADMIN_ID;
  it("allows admin to revoke member access and blocks user immediately", async () => {
    const mockSupabase = {
      from: vi.fn().mockReturnValue({
        update: vi.fn().mockReturnValue({
          eq: vi.fn().mockResolvedValue({ error: null }),
        }),
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({
              data: { id: 12345, role: "member", status: "active", first_name: "Budi" },
              error: null,
            }),
          }),
        }),
      }),
    } as any;

    const repo = new UserRepository(mockSupabase);
    // Mock caller as super admin
    vi.spyOn(repo, "isAdminOrSuperAdmin").mockResolvedValue(true);
    vi.spyOn(repo, "isSuperAdmin").mockImplementation(async (id) => id === OWNER_ID);
    vi.spyOn(repo, "getUser").mockImplementation(async (id) => {
      if (id === 12345) return { id: 12345, role: "member", status: "active", first_name: "Budi" } as any;
      if (id === OWNER_ID) return { id: OWNER_ID, role: "super_admin", status: "active" } as any;
      return null;
    });

    const result = await repo.revokeMemberAccess(12345, OWNER_ID);
    expect(result.success).toBe(true);
  });

  it("prevents revoking primary super_admin", async () => {
    const mockSupabase = {} as any;
    const repo = new UserRepository(mockSupabase);
    vi.spyOn(repo, "isAdminOrSuperAdmin").mockResolvedValue(true);

    const result = await repo.revokeMemberAccess(OWNER_ID, OWNER_ID);
    expect(result.success).toBe(false);
    expect(result.message).toContain("Super Admin");
  });

  it("handles /hapusanggota command and displays member list with revoke buttons", async () => {
    const { handleRevokeMemberCommand } = await import(
      "../src/core/telegram/handlers/member-revocation.handler.js"
    );

    const mockCtx = {
      from: { id: OWNER_ID },
      reply: vi.fn(),
    } as any;

    const mockBCtx = {
      unitConfig: { name: "SPPG Patila", id: "sppg_patila" },
      userRepo: {
        isSuperAdmin: vi.fn().mockResolvedValue(true),
        isAdminOrSuperAdmin: vi.fn().mockResolvedValue(true),
        getAdminsForUnit: vi.fn().mockResolvedValue([
          { id: OWNER_ID, first_name: "Heizaaa", role: "super_admin", status: "active" },
          { id: 100000003, first_name: "Rina M", role: "admin", status: "active" },
        ]),
        getMembersForUnit: vi.fn().mockResolvedValue([
          { id: 12345, first_name: "Budi", role: "member", status: "active" },
        ]),
      },
    } as any;

    await handleRevokeMemberCommand(mockBCtx, mockCtx);
    expect(mockCtx.reply).toHaveBeenCalled();
    const replyText = mockCtx.reply.mock.calls[0][0];
    expect(replyText).toContain("PENGGUNA");
    expect(replyText).toContain("STAF LAPANGAN");
    const replyMarkup = mockCtx.reply.mock.calls[0][1].reply_markup;
    expect(replyMarkup.inline_keyboard[0][0].callback_data).toBe("admin_role:ask:12345:admin");
    expect(replyMarkup.inline_keyboard[0][1].callback_data).toBe("admin_revoke:ask:12345");
  });

  it("handles /users command and displays multi-unit directory with admins and super admins", async () => {
    const { handleListUsersCommand } = await import(
      "../src/core/telegram/handlers/member-revocation.handler.js"
    );

    const mockCtx = {
      from: { id: OWNER_ID },
      reply: vi.fn(),
    } as any;

    const mockBCtx = {
      unitConfig: { name: "SPPG Patila", id: "sppg_patila" },
      userRepo: {
        isSuperAdmin: vi.fn().mockResolvedValue(true),
        isAdminOrSuperAdmin: vi.fn().mockResolvedValue(true),
        getAllUsers: vi.fn().mockResolvedValue([
          { id: OWNER_ID, first_name: "Heizaaa", role: "super_admin", status: "active" },
          { id: 100000003, first_name: "Rina M", role: "admin", status: "active", sppg_assigned_id: "sppg_patila" },
          { id: 100000004, first_name: "Siti Rahma", role: "admin", status: "active", sppg_assigned_id: "sppg_unit2" },
        ]),
      },
    } as any;

    await handleListUsersCommand(mockBCtx, mockCtx);
    expect(mockCtx.reply).toHaveBeenCalled();
    const replyText = mockCtx.reply.mock.calls[0][0];
    expect(replyText).toContain("DIREKTORI PENGGUNA TERDAFTAR (MULTI-UNIT)");
    expect(replyText).toContain("Heizaaa");
    expect(replyText).toContain("Rina M");
    expect(replyText).toContain("Siti Rahma");
  });

  describe("Role Changing (Admin <-> Member)", () => {
    it("allows Super Admin to demote Admin to Member", async () => {
      const mockSupabase = {
        from: vi.fn().mockReturnValue({
          update: vi.fn().mockReturnValue({
            eq: vi.fn().mockResolvedValue({ error: null }),
          }),
        }),
      } as any;

      const repo = new UserRepository(mockSupabase);
      vi.spyOn(repo, "isSuperAdmin").mockImplementation(async (id) => id === OWNER_ID);
      vi.spyOn(repo, "getUser").mockImplementation(async (id) => {
        if (id === 100000003) return { id: 100000003, role: "admin", status: "active", first_name: "Rina M" } as any;
        return null;
      });

      const res = await repo.changeUserRole(100000003, "member", OWNER_ID);
      expect(res.success).toBe(true);
      expect(res.newRole).toBe("member");
      expect(res.previousRole).toBe("admin");
      expect(res.targetName).toBe("Rina M");
    });

    it("allows Super Admin to promote Member to Admin", async () => {
      const mockSupabase = {
        from: vi.fn().mockReturnValue({
          update: vi.fn().mockReturnValue({
            eq: vi.fn().mockResolvedValue({ error: null }),
          }),
        }),
      } as any;

      const repo = new UserRepository(mockSupabase);
      vi.spyOn(repo, "isSuperAdmin").mockImplementation(async (id) => id === OWNER_ID);
      vi.spyOn(repo, "getUser").mockImplementation(async (id) => {
        if (id === 12345) return { id: 12345, role: "member", status: "active", first_name: "Budi" } as any;
        return null;
      });

      const res = await repo.changeUserRole(12345, "admin", OWNER_ID);
      expect(res.success).toBe(true);
      expect(res.newRole).toBe("admin");
      expect(res.previousRole).toBe("member");
    });

    it("rejects non-super admin from changing user role", async () => {
      const mockSupabase = {} as any;
      const repo = new UserRepository(mockSupabase);
      vi.spyOn(repo, "isSuperAdmin").mockResolvedValue(false);

      const res = await repo.changeUserRole(12345, "admin", 999999);
      expect(res.success).toBe(false);
      expect(res.message).toContain("Hanya Super Admin");
    });

    it("strictly prevents modifying Super Admin role", async () => {
      const mockSupabase = {} as any;
      const repo = new UserRepository(mockSupabase);
      vi.spyOn(repo, "isSuperAdmin").mockImplementation(async (id) => id === OWNER_ID);

      const res = await repo.changeUserRole(OWNER_ID, "member", OWNER_ID);
      expect(res.success).toBe(false);
      expect(res.message).toContain("Super Admin tidak dapat diubah");
    });

    it("handles /ubahperan command with valid arguments and notifies user", async () => {
      const { handleRoleChangeCommand } = await import(
        "../src/core/telegram/handlers/member-revocation.handler.js"
      );

      const mockCtx = {
        from: { id: OWNER_ID },
        match: "100000003 member",
        reply: vi.fn(),
        api: {
          sendMessage: vi.fn().mockResolvedValue(true),
        },
      } as any;

      const mockBCtx = {
        unitConfig: { name: "SPPG Patila", id: "sppg_patila" },
        userRepo: {
          isSuperAdmin: vi.fn().mockResolvedValue(true),
          changeUserRole: vi.fn().mockResolvedValue({
            success: true,
            message: "Berhasil",
            targetName: "Rina M",
            previousRole: "admin",
            newRole: "member",
            sppgAssignedId: "sppg_patila",
          }),
        },
      } as any;

      await handleRoleChangeCommand(mockBCtx, mockCtx);
      expect(mockCtx.reply).toHaveBeenCalled();
      const replyText = mockCtx.reply.mock.calls[0][0];
      expect(replyText).toContain("BERHASIL DIUBAH");
      expect(replyText).toContain("Rina M");
      expect(replyText).toContain("Staf Lapangan (Member)");

      // Verified direct notification to target user
      expect(mockCtx.api.sendMessage).toHaveBeenCalledWith(
        100000003,
        expect.stringContaining("Pembaruan Hak Akses Akun MBG"),
        expect.any(Object)
      );
    });

    it("handles role change callback confirmation flow", async () => {
      const { handleRoleChangeCallback } = await import(
        "../src/core/telegram/handlers/member-revocation.handler.js"
      );

      const mockCtxAsk = {
        from: { id: OWNER_ID },
        callbackQuery: { data: "admin_role:ask:100000003:member" },
        answerCallbackQuery: vi.fn(),
        editMessageText: vi.fn(),
      } as any;

      const mockBCtx = {
        unitConfig: { name: "SPPG Patila", id: "sppg_patila" },
        userRepo: {
          isSuperAdmin: vi.fn().mockResolvedValue(true),
          getUser: vi.fn().mockResolvedValue({
            id: 100000003,
            first_name: "Rina M",
            role: "admin",
            status: "active",
            sppg_assigned_id: "sppg_patila",
          }),
          changeUserRole: vi.fn().mockResolvedValue({
            success: true,
            message: "Berhasil",
            targetName: "Rina M",
            previousRole: "admin",
            newRole: "member",
            sppgAssignedId: "sppg_patila",
          }),
        },
      } as any;

      await handleRoleChangeCallback(mockBCtx, mockCtxAsk);
      expect(mockCtxAsk.editMessageText).toHaveBeenCalled();
      const askText = mockCtxAsk.editMessageText.mock.calls[0][0];
      expect(askText).toContain("KONFIRMASI PENURUNAN PERAN KE MEMBER");
      expect(askText).toContain("Rina M");

      const mockCtxConfirm = {
        from: { id: OWNER_ID },
        callbackQuery: { data: "admin_role:confirm:100000003:member" },
        answerCallbackQuery: vi.fn(),
        editMessageText: vi.fn(),
        api: {
          sendMessage: vi.fn().mockResolvedValue(true),
        },
      } as any;

      await handleRoleChangeCallback(mockBCtx, mockCtxConfirm);
      expect(mockCtxConfirm.editMessageText).toHaveBeenCalled();
      const confirmText = mockCtxConfirm.editMessageText.mock.calls[0][0];
      expect(confirmText).toContain("BERHASIL DIPERBARUI");
      expect(mockCtxConfirm.api.sendMessage).toHaveBeenCalledWith(
        100000003,
        expect.stringContaining("Pembaruan Hak Akses Akun MBG"),
        expect.any(Object)
      );
    });

    it("parses natural language 'ubah peran 100000003 jadi anggota' successfully", async () => {
      const { handleRoleChangeCommand } = await import(
        "../src/core/telegram/handlers/member-revocation.handler.js"
      );

      const mockCtx = {
        from: { id: OWNER_ID },
        match: "100000003 jadi anggota",
        reply: vi.fn(),
        api: {
          sendMessage: vi.fn().mockResolvedValue(true),
        },
      } as any;

      const mockBCtx = {
        unitConfig: { name: "SPPG Patila", id: "sppg_patila" },
        userRepo: {
          isSuperAdmin: vi.fn().mockResolvedValue(true),
          changeUserRole: vi.fn().mockResolvedValue({
            success: true,
            message: "Berhasil",
            targetName: "Rina M",
            previousRole: "admin",
            newRole: "member",
            sppgAssignedId: "sppg_patila",
          }),
        },
      } as any;

      await handleRoleChangeCommand(mockBCtx, mockCtx);
      expect(mockBCtx.userRepo.changeUserRole).toHaveBeenCalledWith(100000003, "member", OWNER_ID);
      expect(mockCtx.reply).toHaveBeenCalled();
      const replyText = mockCtx.reply.mock.calls[0][0];
      expect(replyText).toContain("BERHASIL DIUBAH");
    });
  });
});
