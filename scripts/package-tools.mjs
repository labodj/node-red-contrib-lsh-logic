import { execFile } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execute = promisify(execFile);
export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export function run(command, args, options = {}) {
  return execute(command, args, { cwd: repoRoot, maxBuffer: 16 * 1024 * 1024, ...options });
}

function npm(args, cwd) {
  // npm scripts give us the CLI path. Launch it with Node so npm.cmd needs no shell on Windows.
  const cli = process.env.npm_execpath;
  return cli ? run(process.execPath, [cli, ...args], { cwd }) : run("npm", args, { cwd });
}

export async function npmPack(args, cwd = repoRoot) {
  const { stdout } = await npm(["pack", "--json", ...args], cwd);
  const entries = Object.values(JSON.parse(stdout));
  if (entries.length !== 1 || !entries[0].filename) {
    throw new Error("Expected npm pack to report one package with a filename");
  }
  return entries[0];
}

export async function pack(cwd, destination) {
  const entry = await npmPack(["--pack-destination", destination], cwd);
  return join(destination, entry.filename);
}

export function install(cwd, ...tarballs) {
  return npm(
    ["install", "--package-lock=false", "--ignore-scripts", "--no-audit", "--no-fund", ...tarballs],
    cwd,
  );
}
