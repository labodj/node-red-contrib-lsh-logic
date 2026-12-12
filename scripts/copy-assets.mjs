import { copyFileSync, readdirSync } from "node:fs";

// Each Node-RED editor must sit beside its compiled runtime module.
for (const name of readdirSync("src")) {
  if (name.endsWith(".html")) copyFileSync(`src/${name}`, `dist/${name}`);
}
