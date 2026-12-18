import { describe, it, expect } from "vitest";
import { superAdminContactLabel } from "../src/core/utils/super-admin-contact.js";

describe("superAdminContactLabel", () => {
  it("adds the configured handle in parentheses", () => {
    expect(superAdminContactLabel("owner_handle")).toBe(" (@owner_handle)");
    expect(superAdminContactLabel("  @owner_handle  ")).toBe(" (@owner_handle)");
  });

  it("adds nothing when no contact is configured", () => {
    // Handle Telegram pemilik tidak tertulis di kode: tanpa env, pesan tetap jalan.
    expect(superAdminContactLabel("")).toBe("");
    expect(superAdminContactLabel("   ")).toBe("");
  });

  it("drops a value that is not a Telegram username", () => {
    // Nilai dari env tidak boleh menyuntik HTML ke pesan bot.
    expect(superAdminContactLabel("<b>admin</b>")).toBe("");
    expect(superAdminContactLabel("a b")).toBe("");
    expect(superAdminContactLabel("x".repeat(33))).toBe("");
  });
});
