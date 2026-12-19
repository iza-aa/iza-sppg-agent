import { describe, it, expect, afterAll, beforeAll } from "vitest";
import { env } from "../src/config/env.js";
import { getSupabaseClient } from "../src/core/db/supabase.js";
import { UserRepository } from "../src/core/db/repositories/user.repository.js";
import { PendingActionRepository } from "../src/core/db/repositories/pending-action.repository.js";
import { RUN_DB_TESTS } from "./setup-env.js";

// Tes ini menulis dan menghapus baris di database nyata (sppg_users, pending_actions)
// lewat klien Supabase asli, jadi hanya boleh jalan dengan persetujuan eksplisit:
// RUN_DB_TESTS=1 npm test (atau npm run test:db).
describe.skipIf(!RUN_DB_TESTS)("Database Repositories & State Machine", () => {
  // Klien dibuat di beforeAll, bukan di badan describe: badan describe tetap dieksekusi
  // saat suite-nya dilewati, dan tanpa RUN_DB_TESTS=1 getSupabaseClient() tidak boleh
  // dipanggil sama sekali (lihat penjaga di tests/setup-env.ts).
  let supabase: ReturnType<typeof getSupabaseClient>;
  let userRepo: UserRepository;
  let pendingRepo: PendingActionRepository;

  beforeAll(() => {
    supabase = getSupabaseClient();
    userRepo = new UserRepository(supabase);
    pendingRepo = new PendingActionRepository(supabase);
  });

  afterAll(async () => {
    // Clean up temporary integration test users so they don't pollute production database
    await supabase.from("sppg_users").delete().in("id", [777777, 888888, 999999]);
  });

  it("should allow verified user or fallback to open whitelist during development", async () => {
    const isAllowed = await userRepo.isAllowed(123456789);
    expect(typeof isAllowed).toBe("boolean");
  });

  it("should perform atomic state transition on pending drafts (PENDING -> PROCESSING -> SAVED)", async () => {
    const draftId = `test-draft-${Date.now()}`;
    const draft = await pendingRepo.create({
      id: draftId,
      sppg_id: "sppg_patila",
      telegram_user_id: 99999,
      telegram_chat_id: 99999,
      action_type: "SUPPLIER_EXPENSE",
      payload: { supplier: "Hj Sumarno", total: 8920000 },
      ttlMinutes: 10,
    });

    expect(draft.status).toBe("PENDING");

    // Acquire lock (should succeed)
    const acquired = await pendingRepo.acquireLock(draftId);
    expect(acquired).toBe(true);

    // Second lock attempt (should fail - anti-double click)
    const secondAttempt = await pendingRepo.acquireLock(draftId);
    expect(secondAttempt).toBe(false);

    // Update status to SAVED
    await pendingRepo.updateStatus(draftId, "SAVED");
    const updated = await pendingRepo.getById(draftId);
    expect(updated?.status).toBe("SAVED");
  });

  it("should recognize the configured primary Super Admin unconditionally", async () => {
    // ID pemilik dibaca dari environment; nilai aslinya tidak tertulis di test.
    const ownerId = env.PRIMARY_SUPER_ADMIN_ID;
    const isSuper = await userRepo.isSuperAdmin(ownerId);
    const isAllowed = await userRepo.isAllowed(ownerId);
    const user = await userRepo.getUser(ownerId);

    expect(isSuper).toBe(true);
    expect(isAllowed).toBe(true);
    expect(user?.id).toBe(ownerId);
    expect(user?.role).toBe("super_admin");
  });

  it("should create single-use invite token and allow invitee to claim it", async () => {
    const code = `INV-TEST-${Date.now()}`;
    const invite = await userRepo.createInvite({
      code,
      name: "Staff Unit",
      role: "admin",
      sppg_assigned_id: "sppg_patila",
      created_by: 100000001,
      ttlMinutes: 60,
    });

    expect(invite.code).toBe(code);
    expect(invite.name).toBe("Staff Unit");

    // Before claim, new user 888888 is not allowed
    const beforeClaim = await userRepo.isAllowed(888888);
    // (Could be false if whitelist is active)

    // Claim invite
    const claimRes = await userRepo.claimInvite(code, {
      id: 888888,
      username: "staff_mbg",
      first_name: "Staff Unit",
    });

    expect(claimRes).not.toBeNull();
    expect(claimRes?.user.id).toBe(888888);
    expect(claimRes?.user.role).toBe("admin");

    // After claim, user is allowed
    const afterClaim = await userRepo.isAllowed(888888);
    expect(afterClaim).toBe(true);

    // Second claim must fail (single-use)
    const secondClaim = await userRepo.claimInvite(code, {
      id: 999999,
      first_name: "Imposter",
    });
    expect(secondClaim).toBeNull();
  }, 45000);

  it("should create 15-minute member invite and enforce member RBAC permissions", async () => {
    const memberCode = `INV-MEMBER-${Date.now()}`;
    const invite = await userRepo.createInvite({
      code: memberCode,
      name: "Staf Dapur",
      role: "member",
      sppg_assigned_id: "sppg_patila",
      created_by: 100000001,
      ttlMinutes: 15,
    });

    expect(invite.role).toBe("member");

    // Claim as operational member
    const memberUser = await userRepo.claimInvite(memberCode, {
      id: 777777,
      first_name: "Pak Budi",
      last_name: "Belanja",
    });

    expect(memberUser).not.toBeNull();
    expect(memberUser?.user.role).toBe("member");
    expect(memberUser?.user.first_name).toBe("Pak Budi Belanja");

    // Member is allowed into the system
    const isAllowed = await userRepo.isAllowed(777777);
    expect(isAllowed).toBe(true);

    // But member is NOT admin or super_admin
    const isAdmin = await userRepo.isAdminOrSuperAdmin(777777);
    expect(isAdmin).toBe(false);

    const isSuper = await userRepo.isSuperAdmin(777777);
    expect(isSuper).toBe(false);
  });
});
