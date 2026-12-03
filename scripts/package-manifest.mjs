import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const packOutput = execFileSync(
  "npm",
  [
    "pack",
    "--dry-run",
    "--json",
    ...(process.env.LSH_PACKAGE_ARCHIVE ? [process.env.LSH_PACKAGE_ARCHIVE] : []),
  ],
  {
    cwd: repoRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  },
);
const packResult = JSON.parse(packOutput);
const packEntries = Array.isArray(packResult) ? packResult : Object.values(packResult);
if (packEntries.length !== 1) {
  throw new Error("Expected npm pack --dry-run --json to return exactly one package entry");
}

export const [pack] = packEntries;
