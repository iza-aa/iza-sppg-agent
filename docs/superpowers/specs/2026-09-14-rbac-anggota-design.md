# Design Specification: Sistem RBAC Anggota Lapangan & Remote Admin (Ayah) 🛡️📱

**Tanggal**: 14 September 2026  
**Status**: Ready for User Review  
**Target Repository**: `https://github.com/iza-aa/iza-sppg-agent`  
**Komponen Utama**: Telegram Bot Framework (Grammy), Supabase User State, Google Sheets Engine, Notification Dispatcher  

---

## 1. Executive Summary & Latar Belakang

Sistem bot asisten operasional MBG (Makanan Bergizi Gratis) saat ini didominasi oleh kendali administratif tunggal (`admin` dan `super_admin`). Dalam operasional lapangan dapur SPPG yang sebenarnya:
- **Staf Dapur / Lapangan (`member`)**: Berada di lokasi fisik dapur/pasar. Tugas utamanya adalah mencatat transaksi secara cepat dan akurat saat berbelanja bahan di pasar maupun saat menerima dokumen Surat Pesanan resmi (PO/Pagu) dari Satuan Pelayanan Pemenuhan Gizi (SPPG/BGN). Staf tidak memiliki wewenang untuk melihat data rahasia finansial dapur (akumulasi margin keuntungan, saldo sisa, dokumen SPJ resmi BGN).
- **Ayah (`admin`)**: Berperan sebagai pemilik/penanggung jawab operasional yang memantau dari jarak jauh (*remote monitoring*). Ayah membutuhkan kontrol penuh terhadap validitas data tanpa harus terbebani menyetujui (*approve*) setiap transaksi belanja satu per satu di pagi/subuh hari.

Dokumen ini mendefinisikan rancangan arsitektur **Role-Based Access Control (RBAC)** dengan model **Opsi Hibrida (Auto-Save + 1-Tap Undo di Notifikasi Admin)**, mengedepankan prinsip *Clean Architecture*, *Separation of Concerns*, dan kemudahan *maintenance* jangka panjang.

---

## 2. Matriks Wewenang & Batasan Hak Akses (Role Matrix)

Sistem menggunakan 3 level peran di database (`sppg_users`):

| Fitur / Tindakan | `super_admin` (Heizaaa) | `admin` (Ayah) | `member` (Staf Lapangan) | Catatan / Alasan Bisnis |
| :--- | :---: | :---: | :---: | :--- |
| **Input Belanja Suplier** | ✅ | ✅ | ✅ | Foto bon pasar, pesan teks, atau voice note di lokasi. |
| **Input Surat Pesanan SPPG** | ✅ | ✅ | ✅ | Surat pesanan fisik dari BGN yang tiba di lokasi dapur. |
| **Koreksi Draf Sebelum Simpan** | ✅ | ✅ | ✅ | Bebas mengedit toko, nominal, tanggal, & item pada draf berstatus `PENDING`. |
| **Koreksi / Hapus Transaksi Tersimpan** | ✅ | ✅ | ⛔ | Transaksi di Sheets dikunci total bagi staf; harus melalui izin Ayah. |
| **Menerima Alert Real-Time Transaksi** | ✅ | ✅ | ⛔ | Dikirimkan ke semua Admin unit terkait begitu staf klik simpan. |
| **1-Tap Edit & Hapus di Pesan Alert** | ✅ | ✅ | ⛔ | Tombol interaktif instan di Telegram Ayah untuk menganulir kesalahan staf. |
| **Permohonan "Minta Koreksi ke Ayah"** | N/A | N/A | ✅ | Staf dapat mengajukan pembatalan nota miliknya yang salah simpan hari ini. |
| **Lihat Rekap Margin Laba (`/rekap`)** | ✅ | ✅ | ⛔ | Data sensitif keuntungan vendor, dilarang untuk anggota. |
| **Cetak Dokumen SPJ Resmi (`/pdf`)** | ✅ | ✅ | ⛔ | Dokumen pertanggungjawaban hukum pimpinan vendor. |
| **Buka Tautan Google Sheets (`/sheets`)** | ✅ | ✅ | ⛔ | Mencegah perubahan data spreadsheet secara langsung. |
| **Undang / Kelola Staf Baru (`/invite`)** | ✅ | ✅ | ⛔ | Hanya Admin yang berhak menambahkan pengguna ke unit. |
| **Hapus / Cabut Akses Anggota (`/hapusanggota`)** | ✅ | ✅ | ⛔ | Khusus Admin/Super Admin untuk memblokir/mencabut akses staf lapangan. |
| **Daftar Input Mandiri Hari Ini** | ✅ | ✅ | ✅ | Staf hanya dapat melihat daftar nota yang diinput oleh akunnya hari ini. |

---

## 3. Arsitektur & Alur Data Transaksi (Data Flow)

```mermaid
sequenceDiagram
    autonumber
    actor Staf as 🧑‍🍳 Anggota (Staf Lapangan)
    participant Bot as 🤖 Telegram Bot Gateway
    participant Guard as 🛡️ RbacGuardService
    participant Sheet as 📊 Google Sheets & Media Vault
    actor Ayah as 👨‍💼 Ayah (Admin Unit)

    Note over Staf,Bot: Skenario 1: Input Nota Normal
    Staf->>Bot: Kirim Foto Nota / Teks Belanja / Surat Pesanan
    Bot->>Guard: canProcessDraft(userId, actionType)
    Guard-->>Bot: Allowed (member boleh proses draf)
    Bot->>Staf: Draf Interaktif (Opsi koreksi nominal/toko/item)
    Staf->>Bot: Klik "✅ Simpan Data"
    
    Bot->>Sheet: Commit ke Tab 03 / Tab 02 + Drive Vault
    Bot->>Staf: Kirim Konfirmasi Bersih ("✅ Data Berhasil Disimpan")
    
    Bot->>Ayah: 🔔 Kirim Alert Real-Time ke Chat Ayah<br/>Disertai Tombol: [✏️ Edit] [🗑️ Hapus]

    opt Skenario 2: Ayah Menemukan Kesalahan Input (1-Tap Undo)
        Ayah->>Bot: Klik [🗑️ Hapus] pada pesan alert
        Bot->>Ayah: Konfirmasi "⚠️ Yakin hapus transaksi ini?"
        Ayah->>Bot: Klik "Ya, Hapus"
        Bot->>Sheet: Hapus baris di Google Sheets via CascadeDeleteService
        Bot->>Ayah: Update pesan: "🗑️ Telah dibatalkan oleh Ayah"
        Bot->>Staf: Kirim notifikasi: "⚠️ Transaksi [ID] dibatalkan Admin, silakan input ulang."
    end
```

---

## 4. Desain Antarmuka Menu Telegram (UX)

### 4.1 Menu Cepat `/start` Sesuai Peran

1. **Keyboard Menu untuk Ayah (`admin` / `super_admin`)**:
   ```text
   [📊 Rekap Margin]     [📄 Cetak SPJ]
   [📋 Kelola Pagu]       [🔍 Riwayat Transaksi]
   [🌐 Buka Sheets]      [🎟️ Undang Staf]
   [🆔 Profil Akun]
   ```

2. **Keyboard Menu untuk Staf Lapangan (`member`)**:
   ```text
   [📝 Catat Belanja Pasar]   [📋 Input Pesanan BGN]
   [🕒 Input Saya Hari Ini]   [💡 Format & Bantuan]
   [🆔 Profil Akun]
   ```

---

### 4.2 Format Notifikasi Real-Time ke Ayah

Setiap kali data disimpan oleh anggota, bot mengirimkan kartu notifikasi interaktif ke seluruh admin yang terdaftar pada unit tersebut:

```text
🔔 LAPORAN OPERASIONAL MASUK
Unit: SPPG Patila
Dicatat oleh: Budi Prasetyo (Staf Lapangan)
Waktu: 14/09/2026 07:15 WITA

🏷️ Supplier: Toko Ayam Berkah
💰 Total: Rp 650.000 (20 kg Ayam Potong)
🆔 ID: EXP-0914-042
📸 Bukti: [Lihat Nota di Drive]

⚡ Tindakan Cepat:
[✏️ Edit Transaksi]   [🗑️ Hapus Transaksi]
```

Callback data tombol:
- `admin_trx:edit:<transactionId>`
- `admin_trx:delete:<transactionId>`

---

### 4.3 Format Balasan Simpan untuk Anggota

Pesan ke anggota dibuat bersih tanpa menampilkan laba margin maupun sisa pagu unit:

```text
✅ Nota Belanja Berhasil Disimpan!

🏷️ Toko: Toko Ayam Berkah
💰 Nominal: Rp 650.000
🆔 No. Ref: EXP-0914-042
📅 Tanggal: 14 September 2026

ℹ️ Jika ada salah catat, gunakan menu 'Input Saya Hari Ini' untuk meminta koreksi ke Admin.
```

---

### 4.4 Fitur "Input Saya Hari Ini" & Minta Koreksi (Anggota)

Jika staf menekan `[🕒 Input Saya Hari Ini]`:
1. Bot menampilkan daftar 5 nota terakhir yang diinput oleh `userId` anggota tersebut pada hari berjalan.
2. Setiap item memiliki tombol: `[🚨 Minta Koreksi/Hapus]`.
3. Saat ditekan, bot menanyakan alasan singkat (atau konfirmasi 1-klik), lalu mengirim kartu permohonan ke Telegram Ayah:
   ```text
   🚨 PERMOHONAN KOREKSI DARI ANGGOTA
   Pemohon: Budi Prasetyo
   ID Transaksi: EXP-0914-042 (Rp 650.000)
   Alasan: Salah ketik nominal toko

   [✅ Setujui Hapus Baris]   [❌ Tolak Permohonan]
   ```

---

### 4.5 Fitur Hapus / Cabut Akses Anggota (`/hapusanggota`)

Untuk memastikan keamanan jika staf berhenti bekerja atau berganti penugasan, Admin/Super Admin diberikan kontrol penuh mencabut akses anggota:
1. **Perintah Telegram**: `/hapusanggota` atau tombol menu `[👥 Kelola / Cabut Akses Staf]`.
2. **Daftar Staf Unit**: Bot menampilkan seluruh pengguna berstatus aktif dengan peran `member` di unit tersebut.
3. **Tombol Konfirmasi Aman**:
   - Menampilkan konfirmasi 2 langkah: `⚠️ Yakin ingin mencabut akses [Nama Staf] (ID: [TelegramID]) dari unit [NamaUnit]?`
   - Tombol: `[🚫 Ya, Cabut Akses]` | `[❌ Batal]`.
4. **Proteksi Sistem**:
   - `super_admin` dan `admin` tidak bisa dihapus melalui alur ini.
   - User yang dicabut aksesnya langsung dialihkan statusnya ke `blocked` di Supabase dan dihapus dari cache whitelist memori `UserRepository`. Jika ia mengirim pesan lagi, bot otomatis membalas: `⛔ Akses Anda ke bot ini telah dinonaktifkan oleh Admin.`

---

## 5. Rencana Arsitektur Kode (*Clean Code & Modular*)

Untuk menjaga kode tetap bersih, mudah diuji (*testable*), dan mudah dimodifikasi di masa mendatang, fungsionalitas ini dipecah ke dalam modul-modul terisolasi:

### 5.1 Modul Baru & Tanggung Jawab Terpisah

1. **`src/core/security/rbac-guard.service.ts`** (Domain Security Layer)
   - Fungsi tersentralisasi:
     - `canInputExpense(user: SppgUser): boolean` (Semua role aktif)
     - `canInputIncome(user: SppgUser): boolean` (Semua role aktif)
     - `canModifySavedTransaction(user: SppgUser): boolean` (Hanya `admin` & `super_admin`)
     - `canViewFinancialSummary(user: SppgUser): boolean` (Hanya `admin` & `super_admin`)
     - `canExportSpjPdf(user: SppgUser): boolean` (Hanya `admin` & `super_admin`)
     - `canManageUsers(user: SppgUser): boolean` (Hanya `admin` & `super_admin`)
   - Menggantikan pengecekan tersebar `isCallerMember` yang ada di banyak handler.

2. **`src/core/telegram/services/admin-notifier.service.ts`** (Notification Dispatcher Layer)
   - Bertanggung jawab mengambil daftar `admin` & `super_admin` untuk unit `sppg_assigned_id` dari `UserRepository`.
   - Mengirim broadcast kartu notifikasi interaktif saat transaksi tersimpan.
   - Menangani pengiriman alert permohonan koreksi dari anggota ke Ayah.

3. **`src/core/telegram/handlers/admin-action.handler.ts`** (Admin Callback Router)
   - Menangani interaksi tombol `admin_trx:edit:<id>` dan `admin_trx:delete:<id>`.
   - Menghubungkan tombol hapus langsung ke `CascadeDeleteService` dengan konfirmasi aman.
   - Mengirim sinyal feedback ke pesan asli di Telegram Ayah dan pemberitahuan ke Anggota.

4. **`src/core/telegram/handlers/member-history.handler.ts`** (Member Workspace Router)
   - Menangani query nota mandiri hari ini berdasarkan Telegram User ID.
   - Memfasilitasi pembuatan tiket koreksi transaksi.

---

## 6. Rencana Verifikasi & Pengujian (Verification Plan)

### 6.1 Automated Unit Tests (`tests/security/rbac-guard.spec.ts`)
- Memverifikasi wewenang tiap role (`super_admin`, `admin`, `member`):
  - `member` mengizinkan input expense dan input SPPG order.
  - `member` menolak edit transaksi tersimpan, rekap finansial, ekspor PDF, dan invite user.
  - `admin` mengizinkan seluruh aksi operasional unit.

### 6.2 Manual End-to-End Simulation
1. **Simulasi Anggota**:
   - Kirim teks belanja suplier -> Verifikasi konfirmasi sukses bersih tanpa rincian margin.
   - Kirim foto surat pesanan SPPG -> Verifikasi draf item terurai dan sukses tersimpan ke Tab 02.
   - Coba ketik `/rekap` dan `/pdf` -> Verifikasi muncul peringatan akses terbatas.
   - Buka `Input Saya Hari Ini` -> Ajukan minta koreksi.
2. **Simulasi Ayah (Admin)**:
   - Verifikasi notifikasi alert masuk sesaat setelah anggota klik simpan.
   - Tekan tombol `[🗑️ Hapus Transaksi]` -> Verifikasi baris di Google Sheets terhapus dan Anggota menerima notifikasi pembatalan.
   - Tekan tombol `[✏️ Edit Transaksi]` -> Verifikasi wizard edit terbuka di chat Ayah.
