import { describe, it, expect } from "vitest";
import { RbacGuardService } from "../src/core/security/rbac-guard.service.js";

describe("RbacGuardService", () => {
  it("allows member to input expense and income", () => {
    expect(RbacGuardService.canInputExpense("member")).toBe(true);
    expect(RbacGuardService.canInputIncome("member")).toBe(true);
  });

  it("strictly restricts member from financial, spj, and administrative actions", () => {
    expect(RbacGuardService.canModifySavedTransaction("member")).toBe(false);
    expect(RbacGuardService.canViewFinancialSummary("member")).toBe(false);
    expect(RbacGuardService.canExportSpjPdf("member")).toBe(false);
    expect(RbacGuardService.canManageUsers("member")).toBe(false);
    expect(RbacGuardService.canAccessSheets("member")).toBe(false);
  });

  it("allows admin and super_admin for all operations", () => {
    for (const role of ["admin", "super_admin"]) {
      expect(RbacGuardService.canInputExpense(role)).toBe(true);
      expect(RbacGuardService.canInputIncome(role)).toBe(true);
      expect(RbacGuardService.canModifySavedTransaction(role)).toBe(true);
      expect(RbacGuardService.canViewFinancialSummary(role)).toBe(true);
      expect(RbacGuardService.canExportSpjPdf(role)).toBe(true);
      expect(RbacGuardService.canManageUsers(role)).toBe(true);
      expect(RbacGuardService.canAccessSheets(role)).toBe(true);
    }
  });

  it("handles unknown or undefined roles safely", () => {
    expect(RbacGuardService.canInputExpense("unknown")).toBe(false);
    expect(RbacGuardService.canInputIncome(undefined as any)).toBe(false);
    expect(RbacGuardService.canViewFinancialSummary("guest")).toBe(false);
  });
});
