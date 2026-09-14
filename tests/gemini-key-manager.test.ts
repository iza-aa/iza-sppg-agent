import { describe, it, expect } from "vitest";
import { GeminiKeyManager, AVAILABLE_MODELS } from "../src/core/ai/gemini-client.js";

describe("GeminiKeyManager (Round-Robin & Model Cascade)", () => {
  it("should have exactly the 3 requested models in priority order", () => {
    expect(AVAILABLE_MODELS).toEqual([
      "gemini-3.5-flash-lite",
      "gemini-3.1-flash-lite",
      "gemini-3.7-flash",
    ]);
  });

  it("should advance key rotation on each consecutive request (1 -> 2 -> 3 -> 1)", async () => {
    const manager = new GeminiKeyManager("key1, key2, key3");
    const usedKeys: string[] = [];

    // Request 1
    await manager.executeWithFallback(async (genAI, model) => {
      usedKeys.push((genAI as any).apiKey);
      return "res1";
    });

    // Request 2
    await manager.executeWithFallback(async (genAI, model) => {
      usedKeys.push((genAI as any).apiKey);
      return "res2";
    });

    // Request 3
    await manager.executeWithFallback(async (genAI, model) => {
      usedKeys.push((genAI as any).apiKey);
      return "res3";
    });

    // Request 4
    await manager.executeWithFallback(async (genAI, model) => {
      usedKeys.push((genAI as any).apiKey);
      return "res4";
    });

    expect(usedKeys).toEqual(["key1", "key2", "key3", "key1"]);
  });

  it("should cascade through models on the same key if the first model fails", async () => {
    const manager = new GeminiKeyManager("singleKey");
    const attemptedModels: string[] = [];

    const res = await manager.executeWithFallback(async (genAI, model) => {
      attemptedModels.push(model);
      if (model === "gemini-3.5-flash-lite") {
        throw new Error("503 high demand");
      }
      return `success with ${model}`;
    });

    expect(res).toBe("success with gemini-3.1-flash-lite");
    expect(attemptedModels).toEqual([
      "gemini-3.5-flash-lite",
      "gemini-3.1-flash-lite",
    ]);
  });

  it("should advance to next key if all models fail on the current key", async () => {
    const manager = new GeminiKeyManager("keyA, keyB");
    const attempts: Array<{ key: string; model: string }> = [];

    const res = await manager.executeWithFallback(async (genAI, model) => {
      const key = (genAI as any).apiKey;
      attempts.push({ key, model });

      if (key === "keyA") {
        throw new Error("keyA failed");
      }

      return `success with ${key}:${model}`;
    });

    expect(res).toBe("success with keyB:gemini-3.5-flash-lite");
    // keyA tried all 3 models first
    expect(attempts).toEqual([
      { key: "keyA", model: "gemini-3.5-flash-lite" },
      { key: "keyA", model: "gemini-3.1-flash-lite" },
      { key: "keyA", model: "gemini-3.7-flash" },
      { key: "keyB", model: "gemini-3.5-flash-lite" },
    ]);
  });
});
