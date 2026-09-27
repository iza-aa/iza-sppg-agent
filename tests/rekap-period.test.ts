import { describe, it, expect } from "vitest";
import { detectPeriodFilter } from "../src/core/telegram/handlers/report.handler.js";

describe("Rekap Period Filter Detector", () => {
  it("should detect 'bulan kemarin' with preceding year-month format", () => {
    const res = detectPeriodFilter("rekap bulan kemarin");
    expect(res.periodMonth).toBeDefined();
    expect(res.periodMonth).toMatch(/^\d{4}-\d{2}$/);
    expect(res.periodLabel).toContain("Bulan Kemarin");
  });

  it("should detect 'bulan ini'", () => {
    const res = detectPeriodFilter("rekap bulan ini");
    expect(res.periodMonth).toBeDefined();
    expect(res.periodMonth).toMatch(/^\d{4}-\d{2}$/);
    expect(res.periodLabel).toContain("Bulan Ini");
  });

  it("should detect specific month name like 'agustus'", () => {
    const res = detectPeriodFilter("rekap belanja agustus 2026");
    expect(res.periodMonth).toBe("2026-08");
    expect(res.periodLabel).toBe("Agustus 2026");
  });

  it("should fallback to Total Akumulasi if no period mentioned", () => {
    const res = detectPeriodFilter("rekap");
    expect(res.periodMonth).toBeUndefined();
    expect(res.periodLabel).toBe("Total Akumulasi");
  });
});
