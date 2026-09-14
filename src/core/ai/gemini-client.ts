import { GoogleGenerativeAI } from "@google/generative-ai";
import { env } from "../../config/env.js";
import { logger } from "../utils/logger.js";

export const AVAILABLE_MODELS = [
  "gemini-3.5-flash-lite", // 1. Tercepat (~1.9s)
  "gemini-3.1-flash-lite", // 2. Cadangan cepat (~2.5s - 5s)
  "gemini-3.7-flash",      // 3. Penalaran mendalam (~4.5s)
];

export class GeminiKeyManager {
  private currentIndex = 0;
  private keys: string[];

  constructor(keyString: string) {
    this.keys = keyString
      .split(",")
      .map((k) => k.trim())
      .filter((k) => k.length > 0);

    if (this.keys.length === 0) {
      throw new Error("No Gemini API keys provided in configuration");
    }
  }

  getActiveKey(): string {
    return this.keys[this.currentIndex];
  }

  getCurrentIndex(): number {
    return this.currentIndex;
  }

  advanceKey(): string {
    this.currentIndex = (this.currentIndex + 1) % this.keys.length;
    return this.getActiveKey();
  }

  async executeWithFallback<T>(
    fn: (genAI: GoogleGenerativeAI, modelName: string) => Promise<T>
  ): Promise<T> {
    const totalKeys = this.keys.length;
    // Rotasi pasti berurutan di setiap request: 1 -> 2 -> 3 -> 1 ...
    const startKeyIndex = this.currentIndex;
    this.currentIndex = (this.currentIndex + 1) % totalKeys;

    let lastError: any = null;

    // Coba mulai dari key yang sedang gilirannya, jika gagal semua model baru ke key berikutnya
    for (let kAttempt = 0; kAttempt < totalKeys; kAttempt++) {
      const keyIndex = (startKeyIndex + kAttempt) % totalKeys;
      const activeKey = this.keys[keyIndex];
      const genAI = new GoogleGenerativeAI(activeKey);

      // Pada key ini, coba 3 model 1 per 1
      for (const modelName of AVAILABLE_MODELS) {
        try {
          return await fn(genAI, modelName);
        } catch (error: any) {
          lastError = error;
        }
      }
    }

    logger.error({ lastError }, "All Gemini models and API keys in the pool failed");
    throw lastError || new Error("All Gemini models and API keys failed");
  }
}

export const geminiKeyManager = new GeminiKeyManager(env.GEMINI_API_KEYS);

