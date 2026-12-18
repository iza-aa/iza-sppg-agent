import { describe, it, expect, vi, afterEach } from "vitest";
import os from "os";
import path from "path";
import { getHomeDir, homeBinaryCandidates } from "../src/core/utils/home-dir.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("getHomeDir", () => {
  it("follows the home directory of the current user", () => {
    expect(getHomeDir()).toBe(os.homedir());
    expect(path.isAbsolute(getHomeDir())).toBe(true);
  });

  it("returns an empty string instead of throwing when the home directory is unknown", () => {
    // Terjadi pada container tanpa HOME dan tanpa entri passwd untuk uid-nya.
    // Spy dilepas di afterEach, juga saat asersi ini gagal.
    vi.spyOn(os, "homedir").mockImplementation(() => {
      throw new Error("ENOENT: no home directory");
    });
    expect(getHomeDir()).toBe("");
  });
});

describe("homeBinaryCandidates", () => {
  it("lists the user-level bin folders under the given home directory", () => {
    expect(homeBinaryCandidates("/home/someone", "agy")).toEqual([
      path.join("/home/someone", ".local", "bin", "agy"),
      path.join("/home/someone", ".gemini", "antigravity", "bin", "agy"),
      path.join("/home/someone", ".cargo", "bin", "agy"),
      path.join("/home/someone", ".npm-global", "bin", "agy"),
    ]);
  });

  it("yields nothing when the home directory is unknown, so no path is relative to the working directory", () => {
    // Tanpa home, path.join("", ...) menghasilkan ".local/bin/agy" yang dibaca
    // relatif terhadap working directory.
    expect(homeBinaryCandidates("", "agy")).toEqual([]);
  });
});
