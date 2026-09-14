import { describe, it, expect, vi } from "vitest";
import { handleAdminTrxCallback } from "../src/core/telegram/handlers/admin-action.handler.js";

describe("handleAdminTrxCallback", () => {
  it("shows confirmation buttons when admin clicks del button", async () => {
    const mockCtx = {
      callbackQuery: { data: "admin_trx:del:EXP-001" },
      from: { id: 7546537134 },
      answerCallbackQuery: vi.fn(),
      editMessageReplyMarkup: vi.fn(),
    } as any;

    const mockBCtx = {
      userRepo: { isAdminOrSuperAdmin: vi.fn().mockResolvedValue(true) },
    } as any;

    await handleAdminTrxCallback(mockBCtx, mockCtx);
    expect(mockCtx.editMessageReplyMarkup).toHaveBeenCalled();
    const callMarkup = mockCtx.editMessageReplyMarkup.mock.calls[0][0].reply_markup;
    expect(callMarkup.inline_keyboard[0][0].callback_data).toBe("admin_trx:confirm_del:EXP-001");
    expect(callMarkup.inline_keyboard[1][0].callback_data).toBe("admin_trx:cancel:EXP-001");
  });

  it("blocks non-admin users from triggering admin actions", async () => {
    const mockCtx = {
      callbackQuery: { data: "admin_trx:del:EXP-001" },
      from: { id: 99999 },
      answerCallbackQuery: vi.fn(),
    } as any;

    const mockBCtx = {
      userRepo: { isAdminOrSuperAdmin: vi.fn().mockResolvedValue(false) },
    } as any;

    await handleAdminTrxCallback(mockBCtx, mockCtx);
    expect(mockCtx.answerCallbackQuery).toHaveBeenCalledWith(
      expect.objectContaining({ show_alert: true })
    );
  });
});
