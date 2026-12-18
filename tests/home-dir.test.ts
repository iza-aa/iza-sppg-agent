import { describe, it, expect, vi } from "vitest";
import os from "os";
import path from "path";
import { getHomeDir } from "../src/core/utils/home-dir.js";

describe("getHomeDir", () => {
  it("follows the home directory of the current user", () => {
    expect(getHomeDir()).toBe(os.homedir());
    expect(path.isAbsolute(getHomeDir())).toBe(true);
  });

  it("returns an empty string instead of throwing when the home directory is unknown", () => {
    // Terjadi pada container tanpa HOME dan tanpa entri passwd untuk uid-nya.
    vi.spyOn(os, "homedir").mockImplementation(() => {
      throw new Error("ENOENT: no home directory");
    });
    expect(getHomeDir()).toBe("");
    vi.restoreAllMocks();
    expect(getHomeDir()).toBe(os.homedir());
  });
});
