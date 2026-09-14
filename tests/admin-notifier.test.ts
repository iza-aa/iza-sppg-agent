import { describe, it, expect, vi } from "vitest";
import { AdminNotifierService } from "../src/core/telegram/services/admin-notifier.service.js";

describe("AdminNotifierService", () => {
  it("sends expense notification with interactive action buttons to all unit admins", async () => {
    const mockBotApi = {
      sendMessage: vi.fn().mockResolvedValue({ message_id: 12345 }),
    };

    await AdminNotifierService.notifyExpenseSaved({
      botApi: mockBotApi,
      adminIds: [7546537134, 11223344],
      unitName: "SPPG Patila",
      authorName: "Budi (Staf Lapangan)",
      storeName: "Pasar Sayur Sentral",
      totalNominal: 350000,
      transactionId: "EXP-0914-001",
      driveUrl: "https://drive.google.com/test",
      itemSummary: "Kangkung 10 ikat, Wortel 5kg",
    });

    expect(mockBotApi.sendMessage).toHaveBeenCalledTimes(2);

    const firstCall = mockBotApi.sendMessage.mock.calls[0];
    expect(firstCall[0]).toBe(7546537134);
    expect(firstCall[1]).toContain("EXP-0914-001");
    expect(firstCall[1]).toContain("Pasar Sayur Sentral");
    expect(firstCall[1]).toContain("350.000");

    const markup = firstCall[2].reply_markup;
    expect(markup.inline_keyboard[0][0].callback_data).toBe("admin_trx:edit:EXP-0914-001");
    expect(markup.inline_keyboard[0][1].callback_data).toBe("admin_trx:del:EXP-0914-001");
  });

  it("sends income notification to all unit admins", async () => {
    const mockBotApi = {
      sendMessage: vi.fn().mockResolvedValue({ message_id: 12346 }),
    };

    await AdminNotifierService.notifyIncomeSaved({
      botApi: mockBotApi,
      adminIds: [7546537134],
      unitName: "SPPG Patila",
      authorName: "Siti (Staf Dapur)",
      orderNo: "PO-2026-09-01",
      totalNominal: 25000000,
      itemCount: 15,
    });

    expect(mockBotApi.sendMessage).toHaveBeenCalledTimes(1);
    const call = mockBotApi.sendMessage.mock.calls[0];
    expect(call[0]).toBe(7546537134);
    expect(call[1]).toContain("PO-2026-09-01");
    expect(call[1]).toContain("25.000.000");
    expect(call[1]).toContain("15 komoditas");
  });
});
