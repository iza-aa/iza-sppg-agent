import { describe, it, expect } from "vitest";
import { env } from "../src/config/env.js";
import { SPPG_UNITS, getEnabledSppgUnits, getSppgUnitById } from "../src/config/sppg.config.js";

describe("Configuration Loader & SPPG Mapping", () => {
  it("should load environment variables correctly", () => {
    // Hanya bentuk nilainya yang diperiksa: nilai asli hanya boleh ada di .env.
    expect(env.TELEGRAM_BOT_TOKEN_PATILA).toBeDefined();
    expect(env.TELEGRAM_BOT_TOKEN_PATILA.length).toBeGreaterThan(10);
    for (const name of [
      "GOOGLE_DRIVE_FOLDER_ID",
      "GOOGLE_SHEET_ID_MASTER",
      "GOOGLE_SHEET_ID_PATILA",
    ] as const) {
      expect(env[name], name).toMatch(/^[A-Za-z0-9_-]{10,}$/);
    }
  });

  it("should read the owner's Telegram ID from PRIMARY_SUPER_ADMIN_ID", () => {
    expect(Number.isInteger(env.PRIMARY_SUPER_ADMIN_ID)).toBe(true);
    expect(env.PRIMARY_SUPER_ADMIN_ID).toBeGreaterThan(0);
  });

  it("should configure SPPG units accurately", () => {
    expect(SPPG_UNITS.length).toBe(3);
    const patila = getSppgUnitById("sppg_patila");
    expect(patila).toBeDefined();
    expect(patila?.name).toBe("SPPG Patila, Luwu Utara");
    expect(patila?.enabled).toBe(true);

    const enabledUnits = getEnabledSppgUnits();
    expect(enabledUnits.length).toBeGreaterThanOrEqual(1);
    expect(enabledUnits[0].id).toBe("sppg_patila");
  });
});
