import { describe, it, expect, vi } from "vitest";
import { handleMyInputs, handleCorrectionCallback } from "../src/core/telegram/handlers/member-history.handler.js";

describe("Member History & Correction Flow", () => {
  it("renders member inputs list and action buttons", async () => {
    const mockCtx = {
      from: { id: 12345, first_name: "Budi" },
      reply: vi.fn(),
    } as any;

    const mockBCtx = {
      unitConfig: { name: "SPPG Patila", spreadsheetId: "sheet-123" },
      userRepo: {
        getUser: vi.fn().mockResolvedValue({ id: 12345, first_name: "Budi", role: "member" }),
      },
    } as any;

    // Call handleMyInputs
    await handleMyInputs(mockBCtx, mockCtx);
    expect(mockCtx.reply).toHaveBeenCalled();
    const replyText = mockCtx.reply.mock.calls[0][0];
    expect(replyText).toContain("RIWAYAT INPUT BELANJA HARI INI");
  });

  it("handles member requesting correction prompt", async () => {
    const mockCtx = {
      callbackQuery: { data: "req_corr:EXP-0914-042" },
      from: { id: 12345 },
      answerCallbackQuery: vi.fn(),
      reply: vi.fn(),
    } as any;

    const mockBCtx = {} as any;

    await handleCorrectionCallback(mockBCtx, mockCtx);
    expect(mockCtx.reply).toHaveBeenCalled();
    expect(mockCtx.reply.mock.calls[0][0]).toContain("Permohonan Koreksi Transaksi");
    expect(mockCtx.reply.mock.calls[0][0]).toContain("EXP-0914-042");
    expect(mockCtx.answerCallbackQuery).toHaveBeenCalled();
  });
});
