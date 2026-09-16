import { agyConnector } from "./agy-connector.js";
import { staticConversationalReply } from "./static-fallback.js";
import { parseTransactionFromText, ParsedTextTransaction } from "./parsers/text-transaction.parser.js";
import { parsePaguModificationFromText, PaguModificationRequest } from "./parsers/pagu-modification.parser.js";
import { cleanMarkdownToTelegramHtml } from "../telegram/formatter.js";
import { logger } from "../utils/logger.js";

export type MetaAgentIntent =
  | { type: "GET_REKAP" }
  | { type: "GET_PDF" }
  | { type: "GET_SHEETS" }
  | { type: "GET_MY_ID" }
  | { type: "GET_PANDUAN" }
  | { type: "MANAGE_MEMBERS" }
  | { type: "LIST_USERS" }
  | { type: "LIST_TRANSACTIONS"; limit?: number; filterType?: "expense" | "income" | "all" | "picker" }
  | { type: "DETAIL_TRANSACTION"; transactionId: string }
  | { type: "EXPENSE_ITEMS"; expenseId: string }
  | { type: "DELETE_TRANSACTION"; transactionId: string; transactionIds?: string[] }
  | { type: "DELETE_ITEM"; transactionId: string; itemName: string; itemNames?: string[] }
  | { type: "EDIT_TRANSACTION"; transactionId: string; newAmount?: number; newSupplier?: string }
  | { type: "PAGU_MODIFICATION"; request: PaguModificationRequest }
  | { type: "INVITE"; name: string; role: "super_admin" | "admin" | "member" }
  | { type: "LINK_EXPENSE_TO_PAGU"; expenseId: string; paguId: string }
  | { type: "RECORD_TRANSACTION"; parsed: ParsedTextTransaction }
  | { type: "GENERAL_CHAT"; reply: string };

export class MetaAgent {
  /**
   * Classifies user intent from natural language message
   */
  async classifyAndRoute(
    userText: string,
    sppgUnitName = "SPPG BGN",
    userName = "Bapak/Ibu"
  ): Promise<MetaAgentIntent> {
    const text = userText.trim();
    const lower = text.toLowerCase();

    // =========================================================================
    // 1. FAST-PATH HEURISTICS (Sub-millisecond instant matching)
    // =========================================================================

    // Rekap / Margin / KPI
    if (
      lower === "rekap" ||
      lower === "rekap harian" ||
      lower === "rekap hari ini" ||
      lower === "margin" ||
      lower === "keuangan" ||
      lower.includes("rekap hari ini") ||
      lower.includes("margin hari ini") ||
      lower.includes("sisa margin")
    ) {
      return { type: "GET_REKAP" };
    }

    // PDF / Cetak SPJ
    if (
      lower === "pdf" ||
      lower === "cetak pdf" ||
      lower === "unduh pdf" ||
      lower === "cetak spj" ||
      lower === "laporan spj" ||
      lower.includes("kirim pdf") ||
      lower.includes("cetak laporan") ||
      lower.includes("dokumen spj")
    ) {
      return { type: "GET_PDF" };
    }

    // Google Sheets
    if (
      lower === "sheets" ||
      lower === "sheet" ||
      lower === "spreadsheet" ||
      lower === "link sheet" ||
      lower === "buka sheet" ||
      lower === "excel" ||
      lower.includes("buka spreadsheet") ||
      lower.includes("link spreadsheet") ||
      lower.includes("lihat tabel")
    ) {
      return { type: "GET_SHEETS" };
    }

    // User ID / My ID
    if (
      lower === "myid" ||
      lower === "id saya" ||
      lower === "siapa saya" ||
      lower === "status akun" ||
      lower === "cek id" ||
      lower === "cek akses"
    ) {
      return { type: "GET_MY_ID" };
    }

    // Panduan / Bantuan / Help
    if (
      lower === "panduan" ||
      lower === "bantuan" ||
      lower === "help" ||
      lower === "cara pakai" ||
      lower === "cara gunakan" ||
      lower.includes("cara input") ||
      lower.includes("cara belanja") ||
      lower.includes("cara catat") ||
      lower.includes("cara hapus") ||
      lower.includes("cara ubah") ||
      lower.includes("cara edit") ||
      lower.includes("cara ganti") ||
      lower.includes("gimana cara") ||
      lower.includes("bagaimana cara") ||
      /^(?:cara|gimana|bagaimana)\b/i.test(lower) ||
      lower.includes("format belanja") ||
      lower.includes("perintah bot") ||
      lower.includes("panduan bot") ||
      lower.includes("bantuan bot")
    ) {
      return { type: "GET_PANDUAN" };
    }

    // Kelola / Daftar Anggota / Staf / Member
    if (
      lower === "anggota" ||
      lower === "staf" ||
      lower === "staff" ||
      lower === "member" ||
      lower === "daftar anggota" ||
      lower === "daftar staf" ||
      lower === "daftar staff" ||
      lower === "daftar member" ||
      lower === "kelola anggota" ||
      lower === "kelola staf" ||
      lower === "kelola staff" ||
      lower === "kelola member" ||
      lower === "hapus anggota" ||
      lower === "hapus staf" ||
      lower === "hapus staff" ||
      lower === "cabut akses" ||
      lower === "cabut member" ||
      lower === "list anggota" ||
      lower === "list staf" ||
      lower === "list member" ||
      lower === "tim" ||
      lower === "kelola tim" ||
      lower.includes("daftar anggota") ||
      lower.includes("daftar staf") ||
      lower.includes("kelola staf") ||
      lower.includes("kelola anggota") ||
      lower.includes("hapus anggota") ||
      lower.includes("cabut akses")
    ) {
      return { type: "MANAGE_MEMBERS" };
    }

    // Direktori Pengguna Lintas Unit / Users / Admins
    if (
      lower === "users" ||
      lower === "user" ||
      lower === "daftar user" ||
      lower === "daftar users" ||
      lower === "daftar pengguna" ||
      lower === "semua user" ||
      lower === "semua pengguna" ||
      lower === "semua admin" ||
      lower === "admin" ||
      lower === "admins" ||
      lower === "daftar admin" ||
      lower === "list admin" ||
      lower === "list user" ||
      lower === "list users" ||
      lower === "siapa saja admin" ||
      lower === "cek user" ||
      lower === "cek admin" ||
      lower.includes("daftar admin") ||
      lower.includes("daftar user") ||
      lower.includes("semua user") ||
      lower.includes("semua admin") ||
      lower.includes("siapa saja admin")
    ) {
      return { type: "LIST_USERS" };
    }

    // Detail Transaction: e.g. "detail EI002", "cek EI002", "lihat SPPG0126-EI002", "rincian EI002", or standalone code "EI002"
    const hasPurchaseIndicators =
      /\b(?:beli|belanja|nota|pembelian|bon|struk|kuitansi|kwitansi|ongkir|supplier|toko|total|rp|tunai|transfer|hutang|ref|referensi)\b/i.test(text) ||
      /\b(?:kg|ekor|papan|buah|rak|bks|bungkus|ikat|botol|jergen|liter)\b/i.test(text) ||
      /@|\b\d+\s*=\s*\d+/i.test(text) ||
      text.includes("\n");

    const isExplicitRecord = /\b(catat|simpan|input|masukkan|rekam|tulis)\b/i.test(text);
    const isExplicitAction = /\b(ubah|ngubah|mengubah|ganti|mengganti|edit|revisi|koreksi|hapus|delete|batal(?:kan)?|tambah|nambah|menambah|tambahkan|menambahkan|masukkan|input|sisip|sisipkan|salah|harusnya|keliru|bukan|pindah)\b/i.test(text);
    const isPaguContext = /\b(?:ke|di|pada|untuk)?\s*(?:pagu|po|anggaran)\b/i.test(text);

    // Specific fast-path for "rincian bahan / pengeluaran / belanja <ID>" or "edit rincian <ID>"
    const isDeleteVerb = /\b(?:hapus|delete|batal)\b/i.test(lower);
    const rincianBahanMatch = !isDeleteVerb && text.match(
      /\b(?:edit|ubah|ganti|koreksi|lihat|cek|buka|tampilkan)?\s*(?:rincian|detail|daftar)\s+(?:bahan\s+|belanja\s+|pengeluaran\s+|komoditas\s+|nota\s+)*((?:SPPG\d*[-_])?(?:[EI][A-Z]|TRX)\d+)\b/i
    );
    if (rincianBahanMatch) {
      return { type: "EXPENSE_ITEMS", expenseId: rincianBahanMatch[1] };
    }

    const detailPrefixMatch = text.match(/\b(?:detail|lihat|cek|rincian|buka|info)\s+(?:data\s+)?(?:untuk\s+)?(?:kode\s+)?(?:transaksi\s+|nota\s+)?([A-Za-z0-9_-]{3,35})\b/i);
    const standaloneCodeMatch = text.trim().match(/^(?:SPPG\d*[-_])?(?:[EI][A-Z]|TRX)\d+$/i);
    const specificIdInText = text.match(/\b((?:SPPG\d*[-_])?(?:[EI][A-Z]|TRX)\d+)\b/i);

    if (detailPrefixMatch && !isExplicitAction && !hasPurchaseIndicators) {
      return { type: "DETAIL_TRANSACTION", transactionId: detailPrefixMatch[1] };
    }
    if (standaloneCodeMatch) {
      return { type: "DETAIL_TRANSACTION", transactionId: standaloneCodeMatch[0] };
    }
    if (specificIdInText && !isExplicitRecord && !isExplicitAction && !isPaguContext && !hasPurchaseIndicators) {
      return { type: "DETAIL_TRANSACTION", transactionId: specificIdInText[1] };
    }

    // Delete Child Item: e.g. "hapus rincian ceker ayam dari EI001", "hapus pagu ceker ayam dari PO-2026/09/SPPG2-01"
    const deleteChildItemMatch = text.match(
      /\b(?:hapus|delete|batal(?:kan)?)\s+(?:rincian\s+|bahan\s+|pagu\s+|item\s+belanja\s+|item\s+)?(.+?)\s+(?:dari|di|pada|ke)\s+(?:transaksi\s+|nota\s+|po\s+|pagu\s+)?([A-Za-z0-9_/-]{3,35})\b/i
    );
    const deleteChildItemInvertedMatch = text.match(
      /\b(?:hapus|delete|batal(?:kan)?)\s+(?:dari|di|pada|ke)\s+(?:transaksi\s+|nota\s+|po\s+|pagu\s+)?([A-Za-z0-9_/-]{3,35})\s+(?:rincian\s+|bahan\s+|pagu\s+|item\s+belanja\s+|item\s+)?(.+)\b/i
    );

    // Direct match without preposition: e.g. "hapus saos tiram ii002", "hapus ceker ayam EI001"
    const deleteChildItemDirectMatch = text.match(
      /\b(?:hapus|delete|batal(?:kan)?)\s+(?:rincian\s+|bahan\s+|pagu\s+|item\s+belanja\s+|item\s+)?(.+?)\s+((?:SPPG\d*[-_])?(?:[EI][A-Z]|TRX)\d{3,}|PO-[A-Za-z0-9_/-]+|\d{2}\/\d{2}\/\d{2}\/\d{2})\b/i
    );

    const isTrxCode = (s: string) => {
      const clean = s.trim().replace(/^#/g, "");
      return (
        /^(?:SPPG\d*[-_])?(?:[EI][A-Z]|TRX)\d+$/i.test(clean) ||
        /^PO-[A-Za-z0-9_/-]+$/i.test(clean) ||
        /^\d{2}\/\d{2}\/\d{2}\/\d{2}$/.test(clean) ||
        /^(?:ORD|SUPP)-(?:SPPG|EXP)-\d+$/i.test(clean)
      );
    };

    const extractItemNames = (raw: string): string[] => {
      return raw
        .split(/,|\bdan\b|&|\bserta\b|\n/i)
        .map((s) => s.replace(/^(?:pagu|bahan|rincian|item\s+belanja|item)\s+/i, "").trim())
        .filter((s) => Boolean(s) && s.length > 0);
    };

    if (deleteChildItemMatch) {
      const candidateRaw = deleteChildItemMatch[1].trim();
      const candidateId = deleteChildItemMatch[2].trim();
      const items = extractItemNames(candidateRaw);
      if (items.length > 0 && candidateId) {
        return {
          type: "DELETE_ITEM",
          transactionId: candidateId,
          itemName: items[0],
          ...(items.length > 1 ? { itemNames: items } : {}),
        };
      }
    } else if (deleteChildItemInvertedMatch) {
      const candidateId = deleteChildItemInvertedMatch[1].trim();
      const candidateRaw = deleteChildItemInvertedMatch[2].trim();
      const items = extractItemNames(candidateRaw);
      if (items.length > 0 && candidateId) {
        return {
          type: "DELETE_ITEM",
          transactionId: candidateId,
          itemName: items[0],
          ...(items.length > 1 ? { itemNames: items } : {}),
        };
      }
    } else if (deleteChildItemDirectMatch) {
      const candidateRaw = deleteChildItemDirectMatch[1].trim();
      const candidateId = deleteChildItemDirectMatch[2].trim();
      const isDescriptorOnly = /^(?:transaksi|nota|pendapatan|pengeluaran|pagu|pesanan|belanja|faktur|data|rincian|bahan|item|kode|id)$/i.test(candidateRaw);
      const containsTrxCode = candidateRaw.split(/\s+/).some((token) => isTrxCode(token));
      const items = extractItemNames(candidateRaw);
      if (items.length > 0 && candidateId && !isDescriptorOnly && !containsTrxCode) {
        return {
          type: "DELETE_ITEM",
          transactionId: candidateId,
          itemName: items[0],
          ...(items.length > 1 ? { itemNames: items } : {}),
        };
      }
    }

    // Link Expense to Pagu: e.g. "ei001 kaitkan dengan pagu ii001", "kaitkan ei001 ke pagu ii001", "tautkan pengeluaran ei001 ke pagu ii001"
    const linkMatch =
      text.match(/\b(?:kaitkan|tautkan|hubungkan|sambungkan)\s+(?:transaksi\s+|pengeluaran\s+)?([A-Za-z0-9_/-]{3,35})\s+(?:ke|dengan|pada)\s+(?:pagu\s+|pesanan\s+)?([A-Za-z0-9_/-]{3,35})\b/i) ||
      text.match(/\b([A-Za-z0-9_/-]{3,35})\s+(?:kaitkan|tautkan|hubungkan|sambungkan)\s+(?:ke|dengan|pada)\s+(?:pagu\s+|pesanan\s+)?([A-Za-z0-9_/-]{3,35})\b/i);

    if (linkMatch) {
      const cand1 = linkMatch[1].trim();
      const cand2 = linkMatch[2].trim();
      let expenseId = cand1;
      let paguId = cand2;
      if (
        (cand1.toLowerCase().includes("ii") || cand1.toLowerCase().startsWith("po-")) &&
        cand2.toLowerCase().includes("ei")
      ) {
        expenseId = cand2;
        paguId = cand1;
      }
      return { type: "LINK_EXPENSE_TO_PAGU", expenseId, paguId };
    }

    // General Delete Command: e.g.
    // - "hapus pendapatan ii001 dan ii002"
    // - "hapus pagu ii001 dan ii002"
    // - "hapus belanja ei001 dan ei002"
    // - "hapus ii001 dan ii002"
    // - "hapus EI002"
    // - "hapus pagu wortel dan telur"
    const generalDeleteMatch = text.match(
      /\b(?:hapus|delete|batal(?:kan)?)\s+(.+)$/i
    );
    if (generalDeleteMatch) {
      const rawPayload = generalDeleteMatch[1].trim();
      const descriptorRegex = /^(?:transaksi|nota|pendapatan|pengeluaran|pagu|pesanan|belanja|faktur|data|rincian|bahan|item\s+belanja|item|kode|id)\s+/i;
      let payload = rawPayload;

      while (descriptorRegex.test(payload)) {
        payload = payload.replace(descriptorRegex, "").trim();
      }

      const candidateTokens = payload
        .split(/,|\bdan\b|&|\bserta\b|\s+/i)
        .map((s) => s.trim().replace(/^#/g, ""))
        .filter((s) => Boolean(s) && s.length > 0);

      const allAreTrxCodes = candidateTokens.length > 0 && candidateTokens.every((t) => isTrxCode(t));

      if (allAreTrxCodes) {
        return {
          type: "DELETE_TRANSACTION",
          transactionId: candidateTokens[0],
          transactionIds: candidateTokens,
        };
      }

      // Not transaction codes: check if user wants to delete child items/ingredients
      if (payload) {
        const items = extractItemNames(payload);
        if (items.length > 0) {
          return {
            type: "DELETE_ITEM",
            transactionId: "",
            itemName: items[0],
            ...(items.length > 1 ? { itemNames: items } : {}),
          };
        }
      }
    }

    // 0. Pagu Modification: e.g. "ubah bahan ayam jadi 220 ekor pada II005", "tambah bahan kol 55 kg @ 12000 ke pagu II005"
    const hasPaguActionVerb = /\b(ubah|ngubah|mengubah|ganti|mengganti|edit|revisi|koreksi|tambah|nambah|menambah|tambahkan|menambahkan|masukkan|input|sisip|sisipkan|salah|harusnya|keliru|bukan|pindah)\b/i.test(lower);
    const isQuestion = /^(?:cara|gimana|bagaimana)\b/i.test(lower) || lower.includes("?") || lower.includes("gimana") || lower.includes("bagaimana");
    const isExplicitExpense = (lower.includes("pengeluaran") || lower.includes("belanja")) && !lower.includes("pagu") && !lower.includes("po");
    const isPaguModificationText =
      !isQuestion &&
      !isExplicitExpense &&
      hasPaguActionVerb && (
        /\b(pagu|rincian|kuantitas|qty|harga|satuan|bahan|item)\b/i.test(lower) ||
        /\b(?:SPPG\d*[-_])?(?:IH|II)\d+/i.test(lower) ||
        /\b\d{2}\/\d{2}\/\d{2}\/\d{2}\b/.test(lower) ||
        /\bpo\b/i.test(lower)
      );

    if (isPaguModificationText) {
      const paguMod = await parsePaguModificationFromText(text);
      if (paguMod) {
        return { type: "PAGU_MODIFICATION", request: paguMod };
      }
    }

    // 1. Edit Transaction: e.g. "edit EI002 nominal 500000", "ubah EI002 jadi 500rb", or "edit ei006"
    const hasEditVerb = /\b(?:edit|ubah|ganti|koreksi|revisi)\b/i.test(lower);
    const explicitTrxId = text.match(/\b((?:SPPG\d*[-_])?(?:IH|II|EH|EI|TRX)\d+)\b/i);

    if (hasEditVerb && explicitTrxId) {
      const transactionId = explicitTrxId[1];
      const isExpenseId = /^(?:SPPG\d*[-_])?(?:EH|EI|TRX)\d+/i.test(transactionId);

      // Check if specifically asking to view/list rincian bahan of an expense
      const isListingExpenseItems = isExpenseId && (
        /\b(?:rincian|detail|daftar\s+bahan)\b/i.test(lower) ||
        /^(?:edit|ubah|lihat|buka)\s+rincian/i.test(lower)
      ) && !/\b(?:jadi|menjadi|sebanyak|harga|@|\d+\s*(?:kg|ekor|ikat|biji|bungkus|ball|bal|jerigen|liter|btl|botol|karung|ons|gram))\b/i.test(lower);

      if (isListingExpenseItems) {
        return { type: "EXPENSE_ITEMS", expenseId: transactionId };
      }

      // Strip transaction ID from text to prevent false positive regex matches
      const textWithoutTrxId = text.replace(new RegExp(explicitTrxId[0], "i"), " ");

      // Check if user specifically provides supplier
      const suppMatch = textWithoutTrxId.match(/\b(?:supplier|toko|rekanan)\s+(?:ke\s+|jadi\s+)?([A-Za-z0-9\s.,&'-]{2,40})/i);
      const newSupplier = suppMatch ? suppMatch[1].trim() : undefined;

      // Check if user specifically provides nominal / total
      const nominalMatch = textWithoutTrxId.match(/(\d+(?:[.,]\d+)?\s*(?:rb|k|ribu|jt|juta)?|\d{4,})/i);
      let newAmount: number | undefined;
      if (nominalMatch) {
        const raw = nominalMatch[1].toLowerCase().trim();
        if (raw.includes("jt") || raw.includes("juta")) {
          const cleanFloat = parseFloat(raw.replace(/,/g, ".").replace(/[^\d.]/g, ""));
          newAmount = Math.round(cleanFloat * 1000000);
        } else if (raw.includes("rb") || raw.includes("ribu") || raw.includes("k")) {
          const cleanFloat = parseFloat(raw.replace(/,/g, ".").replace(/[^\d.]/g, ""));
          newAmount = Math.round(cleanFloat * 1000);
        } else if (raw.length >= 4) {
          newAmount = parseInt(raw.replace(/[^\d]/g, ""), 10);
        }
      }

      return {
        type: "EDIT_TRANSACTION",
        transactionId,
        newAmount,
        ...(newSupplier ? { newSupplier } : {}),
      };
    }

    const editMatch = text.match(
      /\b(?:edit|ubah|ganti|koreksi|revisi)\s+(?:total(?:\s+belanja)?\s+|nominal\s+)?(?:transaksi\s+|nota\s+|belanja\s+|pengeluaran\s+)?((?:SPPG\d*[-_])?(?:IH|II|EH|EI|TRX)\d{3,}|[A-Za-z0-9_-]{3,35})(.*)/i
    );
    if (editMatch) {
      const transactionId = editMatch[1];
      const reservedKeywords = [
        "peran", "role", "status", "anggota", "member", "staf", "staff", "pagu", "po", "surat",
        "rincian", "detail", "daftar", "riwayat", "pengeluaran", "pendapatan", "belanja", "bahan",
        "item", "transaksi", "nota", "invoice", "toko", "supplier", "metode", "pembayaran", "tanggal",
        "total", "nominal", "harga", "kuantitas", "qty", "satuan"
      ];
      if (!reservedKeywords.includes(transactionId.toLowerCase())) {
        const rest = (editMatch[2] || "").trim();
        const hasItemKeywords = /\b(kuantitas|qty|satuan|kg|kilogram|rak|biji|butir|ekor|jerigen|liter|ikat|ember|karung|bungkus|paket|gram|ons)\b/i.test(rest);
        const isExplicitTotal = /\b(total|nominal|belanja)\b/i.test(lower);

        // If it doesn't specify item modifications or explicitly specifies total/nominal, handle as EDIT_TRANSACTION
        if (!hasItemKeywords || isExplicitTotal) {
          const nominalMatch = rest.match(/(\d+(?:[.,]\d+)?\s*(?:rb|k|ribu|jt|juta)?|\d{4,})/i);
          let newAmount: number | undefined;
          if (nominalMatch) {
            const raw = nominalMatch[1].toLowerCase().trim();
            if (raw.includes("jt") || raw.includes("juta")) {
              const cleanFloat = parseFloat(raw.replace(/,/g, ".").replace(/[^\d.]/g, ""));
              newAmount = Math.round(cleanFloat * 1000000);
            } else if (raw.includes("rb") || raw.includes("ribu") || raw.includes("k")) {
              const cleanFloat = parseFloat(raw.replace(/,/g, ".").replace(/[^\d.]/g, ""));
              newAmount = Math.round(cleanFloat * 1000);
            } else if (raw.length >= 4) {
              newAmount = parseInt(raw.replace(/[^\d]/g, ""), 10);
            }
          }

          if (newAmount !== undefined || isExplicitTotal || !rest) {
            return { type: "EDIT_TRANSACTION", transactionId, newAmount };
          }
        }
      }
    }

    // List Transactions / Riwayat (Pengeluaran vs Pendapatan vs General)
    const isExpenseHistory =
      lower.includes("riwayat pengeluaran") ||
      lower.includes("daftar pengeluaran") ||
      lower.includes("riwayat belanja") ||
      lower.includes("daftar belanja") ||
      lower === "pengeluaran" ||
      lower === "belanja";

    const isIncomeHistory =
      lower.includes("riwayat pendapatan") ||
      lower.includes("daftar pendapatan") ||
      lower.includes("riwayat pagu") ||
      lower.includes("daftar pagu") ||
      lower.includes("riwayat pemasukan") ||
      lower === "pendapatan" ||
      lower === "pemasukan";

    const isGeneralHistory =
      lower === "transaksi" ||
      lower === "riwayat" ||
      lower.includes("transaksi terakhir") ||
      lower.includes("daftar transaksi") ||
      lower.includes("riwayat transaksi") ||
      /\b\d+\s+transaksi\b/i.test(lower);

    if (isExpenseHistory || isIncomeHistory || isGeneralHistory) {
      const matchLimit = text.match(/(\d+)\s+transaksi/i);
      const limit = matchLimit ? parseInt(matchLimit[1], 10) : 8;
      const filterType: "expense" | "income" | "picker" = isExpenseHistory
        ? "expense"
        : (isIncomeHistory ? "income" : "picker");
      return { type: "LIST_TRANSACTIONS", limit, filterType };
    }

    // Invite: e.g. "undang admin", "invite admin", "buat link undangan", "undang Budi admin"
    const inviteMatch = text.match(/\b(?:undang|invite|tambah\s+operator)\b(?:\s+([a-zA-Z0-9_]+))?(?:\s+(admin|member|super_admin))?/i);
    if (inviteMatch) {
      let role: "super_admin" | "admin" | "member" = "admin";
      let name = "";
      const p1 = (inviteMatch[1] || "").toLowerCase();
      const p2 = (inviteMatch[2] || "").toLowerCase();

      if (p1 === "admin" || p1 === "member" || p1 === "super_admin") {
        role = p1 as any;
      } else if (p2 === "admin" || p2 === "member" || p2 === "super_admin") {
        role = p2 as any;
        name = inviteMatch[1];
      } else if (inviteMatch[1]) {
        name = inviteMatch[1];
      }
      return { type: "INVITE", name, role };
    }

    // =========================================================================
    // 2. CHECK FOR NATURAL FINANCIAL LOGGING ("beli ayam 200rb", "catat pesanan")
    // =========================================================================
    const isQuestionOrInquiry =
      /\?$/.test(text) ||
      /^(apa|apakah|siapa|kenapa|mengapa|bagaimana|gimana|kapan|resep|tips|menu|cerita(?:kan)?|tolong jelaskan|jelaskan|hitung(?:kan)?|bisa\s+(?:jelaskan|bantu|jawab))\b/i.test(
        text
      );

    const isExplicitRecordCommand = /\b(catat|simpan|input|masukkan|rekam|tulis)\b/i.test(text);

    // Only attempt transaction parsing if it is NOT an inquisitive question, OR user explicitly says "catat..."
    const hasFinancialKeywords =
      (!isQuestionOrInquiry || isExplicitRecordCommand) &&
      /\b(beli|belanja|bayar|pesan(?:an)?|nota|pagu|plafon|supplier|struk|bon|kg|ekor|jerigen|rb|ribu|jt|juta|rp|\d{4,})\b/i.test(
        text
      );

    if (hasFinancialKeywords) {
      try {
        const parsed = await parseTransactionFromText(text, sppgUnitName);
        if (parsed) {
          return { type: "RECORD_TRANSACTION", parsed };
        }
      } catch (err) {
        logger.warn({ err }, "Could not parse text as transaction");
      }
    }

    // =========================================================================
    // 3. TRUE AI CONVERSATIONAL ENGINE (Universal Intelligence & BGN Specialist)
    // =========================================================================
    return await this.generateConversationalReply(text, sppgUnitName, userName);
  }

  private async generateConversationalReply(
    userText: string,
    sppgUnitName: string,
    userName = "Bapak/Ibu"
  ): Promise<MetaAgentIntent> {
    const systemInstruction = `Anda adalah True AI Assistant yang sangat cerdas, berwawasan luas, ramah, santun, dan solutif untuk unit operasional ${sppgUnitName} (Program Makanan Bergizi Gratis - Badan Gizi Nasional).
Pengguna yang sedang berbicara dengan Anda adalah: ${userName}.
Sapa dan panggil beliau secara santun dan akrab dengan sebutan "${userName}" (misalnya: "Halo ${userName}", "Baik ${userName}", atau gunakan sapaan yang sesuai).

Prinsip Utama:
1. Anda adalah TRUE AI: Anda mampu dan bersedia menjawab APAPUN yang dikatakan, ditanyakan, atau didiskusikan oleh pengguna dengan tuntas, cerdas, dan memuaskan.
2. Cakupan Pengetahuan:
   - Menjawab pertanyaan umum, sains, resep masakan MBG bergizi, porsi makan anak sekolah, tips bahan pangan, matematika/hitungan, obrolan santai, hingga saran operasional.
   - Paham menyeluruh tentang operasional SPPG MBG Badan Gizi Nasional: plafon/pagu pesanan, belanja riil pasar, rekanan supplier, margin keuntungan, dan SPJ.
3. Fitur Sistem:
   - Jika pengguna ingin mencatat belanja, mereka cukup mengetik (misal: "Beli ayam 250rb di pasar ayam tunai").
   - Jika ingin melihat ringkasan keuntungan, ketik "rekap" atau "margin".
   - Jika ingin dokumen SPJ resmi, ketik "cetak pdf".
   - Jika ingin membuka spreadsheet, ketik "buka sheets".
4. ATURAN FORMATTING TELEGRAM (SANGAT PENTING):
   - DILARANG KERAS menggunakan markdown header ("###", "##", "#"). Telegram tidak mendukung header markdown dan akan terlihat kotor/rusak di chat!
   - Gunakan format HTML Telegram resmi:
     • Gunakan <b>teks tebal</b> untuk judul atau penekanan (JANGAN gunakan ### atau **).
     • Gunakan simbol bullet "• " untuk poin-poin daftar (JANGAN gunakan tanda bintang * atau -).
     • Gunakan <code>kode/perintah</code> untuk contoh format belanjaan atau teks yang bisa disalin.
     • Gunakan <i>miring</i> untuk istilah teknis atau catatan tambahan.
   - JANGAN PERNAH menolak pertanyaan pengguna atau mengatakan "saya hanya bot keuangan". Jawablah segala hal yang ditanyakan pengguna dengan bijak dan tuntas!
5. INTEGRITAS DATA KEUANGAN (ANTI-HALUSINASI SANGAT KETAT):
   - DILARANG KERAS mengarang, mereka-reka, atau berhalusinasi rincian transaksi, nomor nota, nominal belanja, maupun nama supplier jika Anda tidak memegang data aslinya dari Google Sheets!
   - Jika pengguna menanyakan status atau rincian transaksi tertentu, jangan mengarang data fiktif! Arahkan pengguna dengan sopan untuk mengetik "transaksi" atau menekan tombol [🔍 Riwayat Belanja] agar data asli ditarik langsung dari Google Sheets.`;

    try {
      const reply = await agyConnector.executeConversation(systemInstruction, userText, sppgUnitName);
      return { type: "GENERAL_CHAT", reply: cleanMarkdownToTelegramHtml(reply) };
    } catch {
      return {
        type: "GENERAL_CHAT",
        reply: cleanMarkdownToTelegramHtml(staticConversationalReply(sppgUnitName)),
      };
    }
  }
}

export const metaAgent = new MetaAgent();
