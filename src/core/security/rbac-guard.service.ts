export type UserRole = "super_admin" | "admin" | "member";

export class RbacGuardService {
  private static validRoles = new Set<string>(["super_admin", "admin", "member"]);
  private static adminRoles = new Set<string>(["super_admin", "admin"]);

  /**
   * Staf lapangan & Admin diizinkan mencatat pengeluaran belanja pasar
   */
  static canInputExpense(role?: string): boolean {
    if (!role) return false;
    return this.validRoles.has(role);
  }

  /**
   * Staf lapangan & Admin diizinkan mencatat surat pesanan SPPG (Pagu Pendapatan) dari lokasi
   */
  static canInputIncome(role?: string): boolean {
    if (!role) return false;
    return this.validRoles.has(role);
  }

  /**
   * Hanya Admin & Super Admin yang boleh memodifikasi/menghapus transaksi yang sudah tersimpan di Sheets
   */
  static canModifySavedTransaction(role?: string): boolean {
    if (!role) return false;
    return this.adminRoles.has(role);
  }

  /**
   * Hanya Admin & Super Admin yang boleh melihat akumulasi margin keuntungan dan rekap finansial (/rekap)
   */
  static canViewFinancialSummary(role?: string): boolean {
    if (!role) return false;
    return this.adminRoles.has(role);
  }

  /**
   * Hanya Admin & Super Admin yang boleh mencetak dokumen resmi SPJ BGN (/pdf)
   */
  static canExportSpjPdf(role?: string): boolean {
    if (!role) return false;
    return this.adminRoles.has(role);
  }

  /**
   * Hanya Admin & Super Admin yang boleh mengundang (/invite) atau mencabut akun anggota (/hapusanggota)
   */
  static canManageUsers(role?: string): boolean {
    if (!role) return false;
    return this.adminRoles.has(role);
  }

  /**
   * Hanya Admin & Super Admin yang diberikan tautan spreadsheet langsung (/sheets)
   */
  static canAccessSheets(role?: string): boolean {
    if (!role) return false;
    return this.adminRoles.has(role);
  }
}
