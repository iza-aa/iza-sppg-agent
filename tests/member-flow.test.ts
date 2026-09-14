import { describe, it, expect, vi } from "vitest";
import { RbacGuardService } from "../src/core/security/rbac-guard.service.js";

describe("Member Flow Authorization", () => {
  it("allows member to input expense and sppg_order", () => {
    expect(RbacGuardService.canInputExpense("member")).toBe(true);
    expect(RbacGuardService.canInputIncome("member")).toBe(true);
  });

  it("blocks member from accessing reports, spj pdf, sheets and user management", () => {
    expect(RbacGuardService.canViewFinancialSummary("member")).toBe(false);
    expect(RbacGuardService.canExportSpjPdf("member")).toBe(false);
    expect(RbacGuardService.canAccessSheets("member")).toBe(false);
    expect(RbacGuardService.canManageUsers("member")).toBe(false);
    expect(RbacGuardService.canModifySavedTransaction("member")).toBe(false);
  });

  it("allows admin full operational access", () => {
    expect(RbacGuardService.canInputExpense("admin")).toBe(true);
    expect(RbacGuardService.canInputIncome("admin")).toBe(true);
    expect(RbacGuardService.canViewFinancialSummary("admin")).toBe(true);
    expect(RbacGuardService.canExportSpjPdf("admin")).toBe(true);
    expect(RbacGuardService.canAccessSheets("admin")).toBe(true);
    expect(RbacGuardService.canManageUsers("admin")).toBe(true);
    expect(RbacGuardService.canModifySavedTransaction("admin")).toBe(true);
  });
});
