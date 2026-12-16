import { npmPack } from "./package-tools.mjs";
export { repoRoot } from "./package-tools.mjs";

// The contents check and documentation links must inspect the same package.
const archive = process.env.LSH_PACKAGE_ARCHIVE;
export const pack = await npmPack(["--dry-run", ...(archive ? [archive] : [])]);
