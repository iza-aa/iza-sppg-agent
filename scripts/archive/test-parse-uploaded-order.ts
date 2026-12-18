import fs from "fs";
import { parseSppgOrderFromImage } from "../../src/core/ai/parsers/sppg-order.parser.js";

// Jalankan: npx tsx scripts/archive/test-parse-uploaded-order.ts <path gambar pesanan SPPG>
async function testParse() {
  const imgPath = process.argv[2];
  if (!imgPath) {
    console.error("Usage: npx tsx scripts/archive/test-parse-uploaded-order.ts <path-to-order-image>");
    process.exitCode = 1;
    return;
  }
  const buffer = fs.readFileSync(imgPath);
  console.log("Parsing image with Gemini Vision...");
  const result = await parseSppgOrderFromImage(buffer, "image/png", "SPPG Patila, Luwu Utara");
  console.log("\n=== PARSED SPPG ORDER RESULT ===");
  console.log(`Unit: ${result.sppg_unit}`);
  console.log(`No SPPG: ${result.order_no}`);
  console.log(`Tanggal Pesanan: ${result.order_date}`);
  console.log(`Total Pagu: Rp ${result.total_amount.toLocaleString("id-ID")}`);
  console.log(`Jumlah Item: ${result.items.length}`);
  console.log(`Penandatangan: ${result.signed_by}`);
  console.log(`\nSample 5 Items:`);
  result.items.slice(0, 5).forEach((it, idx) => {
    console.log(`  ${idx+1}. ${it.item_name} | Qty: ${it.qty} ${it.unit} | Harga: Rp ${it.price.toLocaleString("id-ID")} | Total: Rp ${it.total_price.toLocaleString("id-ID")} | Supplier: ${it.supplier_target}`);
  });
}

testParse().catch(console.error);
