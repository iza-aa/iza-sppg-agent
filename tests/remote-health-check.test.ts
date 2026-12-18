import { describe, it, expect, beforeAll, afterAll } from "vitest";
import http from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { fileURLToPath } from "node:url";

// scripts/deploy.sh menjalankan script ini di VPS lewat "bash -s". Di sini script yang
// sama dijalankan lokal terhadap server HTTP dummy, tanpa menyentuh server mana pun.
const execFileAsync = promisify(execFile);
const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../scripts/remote-health-check.sh");

type TestServer = http.Server & { port: number };

async function listen(handler: (request: http.IncomingMessage, response: http.ServerResponse) => void): Promise<TestServer> {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  return Object.assign(server, { port: address.port });
}

function close(server: http.Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

function runCheck(env: Record<string, string>) {
  return execFileAsync("bash", [SCRIPT], { env: { ...process.env, ...env }, timeout: 30_000 });
}

describe.skipIf(process.platform === "win32")("scripts/remote-health-check.sh", () => {
  let healthy: TestServer;
  let recovering: TestServer;
  let failing: TestServer;
  let closedPort: number;

  beforeAll(async () => {
    healthy = await listen((_request, response) => {
      response.writeHead(200).end("ok");
    });

    let requests = 0;
    recovering = await listen((_request, response) => {
      requests += 1;
      response.writeHead(requests < 3 ? 503 : 200).end();
    });

    failing = await listen((_request, response) => {
      response.writeHead(503).end("starting");
    });

    // Port yang pasti tidak ada yang mendengarkan: buat lalu tutup.
    const probe = await listen((_request, response) => response.end());
    closedPort = probe.port;
    await close(probe);
  });

  afterAll(async () => {
    await Promise.all([healthy, recovering, failing].map(close));
  });

  it("passes when the app answers /health with 200", async () => {
    const { stdout } = await runCheck({ APP_PORT: String(healthy.port), HEALTH_ATTEMPTS: "2", HEALTH_DELAY: "0" });
    expect(stdout).toContain("/health");
  });

  it("keeps trying while the app is still starting, then passes", async () => {
    const { stdout } = await runCheck({ APP_PORT: String(recovering.port), HEALTH_ATTEMPTS: "4", HEALTH_DELAY: "0" });
    expect(stdout).toContain("3 dari 4");
  });

  it("fails when the app keeps answering with an error status", async () => {
    await expect(
      runCheck({ APP_PORT: String(failing.port), HEALTH_ATTEMPTS: "2", HEALTH_DELAY: "0" })
    ).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining("tidak menjawab /health") });
  });

  it("fails when nothing listens on the port", async () => {
    await expect(
      runCheck({ APP_PORT: String(closedPort), HEALTH_ATTEMPTS: "2", HEALTH_DELAY: "0" })
    ).rejects.toMatchObject({ code: 1 });
  });
});
