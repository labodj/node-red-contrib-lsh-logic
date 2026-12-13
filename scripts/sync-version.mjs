import { readFileSync, writeFileSync } from "node:fs";

const manifest = new URL("../package.json", import.meta.url);
const target = new URL("../src/version.ts", import.meta.url);
const { version } = JSON.parse(readFileSync(manifest, "utf8"));
if (typeof version !== "string" || !version.trim()) {
  throw new Error("package.json must expose a non-empty string version.");
}

const nextVersionModule = `// Generated from package.json by npm run sync:version.
export const PACKAGE_VERSION = ${JSON.stringify(version)};
`;

try {
  if (readFileSync(target, "utf8") === nextVersionModule) process.exit(0);
} catch (error) {
  if (error?.code !== "ENOENT") throw error;
}

if (process.argv.includes("--check")) {
  console.error(
    "src/version.ts is out of sync with package.json. Run `npm run sync:version` to regenerate it.",
  );
  process.exit(1);
}
writeFileSync(target, nextVersionModule, "utf8");
