import { describe, it, expect, vi } from "vitest";
import { UserRepository } from "../src/core/db/repositories/user.repository.js";

describe("Member Revocation", () => {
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
    vi.spyOn(repo, "isSuperAdmin").mockImplementation(async (id) => id === 7546537134);
    vi.spyOn(repo, "getUser").mockImplementation(async (id) => {
      if (id === 12345) return { id: 12345, role: "member", status: "active", first_name: "Budi" } as any;
      if (id === 7546537134) return { id: 7546537134, role: "super_admin", status: "active" } as any;
      return null;
    });

    const result = await repo.revokeMemberAccess(12345, 7546537134);
    expect(result.success).toBe(true);
  });

  it("prevents revoking primary super_admin", async () => {
    const mockSupabase = {} as any;
    const repo = new UserRepository(mockSupabase);
    vi.spyOn(repo, "isAdminOrSuperAdmin").mockResolvedValue(true);

    const result = await repo.revokeMemberAccess(7546537134, 7546537134);
    expect(result.success).toBe(false);
    expect(result.message).toContain("Super Admin");
  });

  it("handles /hapusanggota command and displays member list with revoke buttons", async () => {
    const { handleRevokeMemberCommand } = await import(
      "../src/core/telegram/handlers/member-revocation.handler.js"
    );

    const mockCtx = {
      from: { id: 7546537134 },
      reply: vi.fn(),
    } as any;

    const mockBCtx = {
      unitConfig: { name: "SPPG Patila", id: "sppg_patila" },
      userRepo: {
        isAdminOrSuperAdmin: vi.fn().mockResolvedValue(true),
        getMembersForUnit: vi.fn().mockResolvedValue([
          { id: 12345, first_name: "Budi", role: "member", status: "active" },
        ]),
      },
    } as any;

    await handleRevokeMemberCommand(mockBCtx, mockCtx);
    expect(mockCtx.reply).toHaveBeenCalled();
    const replyText = mockCtx.reply.mock.calls[0][0];
    expect(replyText).toContain("DAFTAR STAF LAPANGAN");
    const replyMarkup = mockCtx.reply.mock.calls[0][1].reply_markup;
    expect(replyMarkup.inline_keyboard[0][0].callback_data).toBe("admin_revoke:ask:12345");
  });
});
