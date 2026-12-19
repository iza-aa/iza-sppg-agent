import { describe, it, expect } from "vitest";
import sharp from "sharp";
import { optimizeReceiptImage } from "../src/core/utils/image-optimizer.js";

// Poto struk dari pengguna kadang datang terpotong. Kode di src sengaja meminta sharp
// memaafkan data piksel yang rusak (lihat opsi failOn di sana), jadi berkas seperti itu
// tetap dioptimasi; hanya masukan yang sama sekali bukan gambar yang dikembalikan apa
// adanya. Tes di sini menjaga dua perilaku itu pada versi sharp yang terpasang.

async function jpegOf(width: number, height: number): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 3, background: { r: 30, g: 120, b: 200 } },
  })
    .jpeg({ quality: 90 })
    .toBuffer();
}

describe("image optimizer", () => {
  it("still optimizes a JPEG whose data is cut short", async () => {
    const whole = await jpegOf(1600, 1200);
    const truncated = whole.subarray(0, Math.floor(whole.length * 0.6));

    const result = await optimizeReceiptImage(truncated);

    // Bukan hasil fallback: ukurannya menyusut dan lebar maksimumnya diterapkan.
    expect(result.optimizedSize).toBeLessThan(truncated.length);
    expect(result.width).toBe(1200);
    expect(result.format).toBe("webp");
    const metadata = await sharp(result.buffer).metadata();
    expect(metadata.format).toBe("webp");
  });

  it("returns the input as it is when it is not an image", async () => {
    const notAnImage = Buffer.from("ini bukan gambar, hanya teks biasa");

    const result = await optimizeReceiptImage(notAnImage);

    expect(result.buffer.equals(notAnImage)).toBe(true);
    expect(result.optimizedSize).toBe(notAnImage.length);
    expect(result.reductionPercentage).toBe(0);
  });
});
