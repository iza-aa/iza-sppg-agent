import { describe, it, expect, afterAll } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

// scripts/deploy.sh berhenti lebih dulu di pemeriksaan lokal sebelum menyentuh server.
// Tes ini menjalankannya di repo sementara dengan nilai contoh, jadi tidak ada koneksi
// keluar: baris terakhir yang tercapai adalah pemeriksaan kunci SSH.
const execFileAsync = promisify(execFile);
const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../scripts/deploy.sh");
const created: string[] = [];

async function gitRepo(branch: string): Promise<string> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mbg-deploy-guard-"));
  created.push(dir);
  const git = (...args: string[]) => execFileAsync("git", args, { cwd: dir });
  await git("init", "--quiet");
  await git("symbolic-ref", "HEAD", `refs/heads/${branch}`);
  fs.writeFileSync(path.join(dir, "tracked.txt"), "one\n");
  await git("add", "tracked.txt");
  await git("-c", "user.name=test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", "commit", "--quiet", "-m", "init");
  return dir;
}

function deployFrom(dir: string) {
  const envFile = path.join(dir, "deploy.env");
  fs.writeFileSync(
    envFile,
    [
      "VPS_HOST=192.0.2.10",
      "VPS_USER=deploy",
      "KEY_PATH=/nonexistent/deploy-key",
      "REMOTE_DIR=/srv/mbg-assistant",
      'PM2_NAME="mbg-assistant"',
      "",
    ].join("\n")
  );
  return execFileAsync("bash", [SCRIPT], { cwd: dir, env: { ...process.env, DEPLOY_ENV: envFile }, timeout: 30_000 });
}

describe.skipIf(process.platform === "win32")("scripts/deploy.sh branch guard", () => {
  afterAll(() => {
    for (const dir of created) fs.rmSync(dir, { recursive: true, force: true });
  });

  it("refuses to deploy from a branch other than main", async () => {
    const dir = await gitRepo("fix/something");
    await expect(deployFrom(dir)).rejects.toMatchObject({
      code: 1,
      stderr: expect.stringContaining("branch main"),
    });
  });

  it("refuses to deploy with tracked changes that are not committed", async () => {
    const dir = await gitRepo("main");
    fs.writeFileSync(path.join(dir, "tracked.txt"), "two\n");
    await expect(deployFrom(dir)).rejects.toMatchObject({
      code: 1,
      stderr: expect.stringContaining("belum di-commit"),
    });
  });

  it("lets a clean main continue to the SSH key check", async () => {
    const dir = await gitRepo("main");
    await expect(deployFrom(dir)).rejects.toMatchObject({
      code: 1,
      stderr: expect.stringContaining("Kunci SSH tidak ditemukan"),
    });
  });
});
