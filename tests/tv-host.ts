import { expect, type Page } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import type { Dashboard } from "../src/tv/contract";

export const origin = (port: number) => "http://127.0.0.1:" + port;
export const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
export async function ready(child: ChildProcess, marker: string) {
  await new Promise<void>((resolve, reject) => {
    child.stdout!.on("data", (data) => {
      if (String(data).includes(marker)) resolve();
    });
    child.once("error", reject);
    child.once("exit", () => reject(Error("TV service exited before startup")));
  });
}
export async function stop(child?: ChildProcess) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const stopped = once(child, "exit");
  child.kill("SIGTERM");
  await stopped;
}
export function manager(page: Page): Promise<Dashboard> {
  return page.evaluate(async () =>
    (
      await fetch("/manage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "list" }),
      })
    ).json(),
  );
}
export async function picture(page: Page) {
  await expect
    .poll(() =>
      page
        .locator("video")
        .evaluate(
          (v: HTMLVideoElement) => v.getVideoPlaybackQuality().totalVideoFrames,
        ),
    )
    .toBeGreaterThan(0);
}
export async function capture(page: Page, name: string) {
  if (process.env.TV_PROOF_DIR)
    await page.screenshot({
      path: join(process.env.TV_PROOF_DIR, name + ".png"),
      fullPage: true,
    });
}
export const launch = (
  args: string[],
  port: number,
  env: NodeJS.ProcessEnv = {},
) =>
  spawn(process.execPath, ["--import", "tsx", ...args], {
    env: {
      ...process.env,
      ...env,
      TV_OWNER_PORT: String(port),
      TV_PORT: String(port + 1),
      TV_LAN_IPV4: "",
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
