#!/usr/bin/env node
import { access, copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { install, pack, repoRoot as root, run } from "./package-tools.mjs";

const adjacentCoordinatorRoot = resolve(root, "..", "labo-smart-home-coordinator");

const ensureBuildExists = async () => {
  await access(join(root, "dist", "lsh-logic.js"));
  await access(join(root, "dist", "lsh-logic.html"));
  await access(join(root, "dist", "lsh-actuator-sync.js"));
  await access(join(root, "dist", "lsh-actuator-sync.html"));
  await access(join(root, "dist", "lsh-external-state.js"));
  await access(join(root, "dist", "lsh-external-state.html"));
  await access(join(root, "dist", "node-red-runtime.js"));
};

const readJsonFile = async (path) => JSON.parse(await readFile(path, "utf8"));

const readOptionalJsonFile = async (path) => {
  try {
    return await readJsonFile(path);
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
    return null;
  }
};

const localCoordinatorPackage = async () => {
  const args = process.argv.slice(2);
  if (!args.length) return null;
  if (args.length !== 1 || args[0] !== "--with-local-coordinator") {
    throw new Error("Usage: verify-package.mjs [--with-local-coordinator]");
  }
  const { name, version } = await readJsonFile(join(adjacentCoordinatorRoot, "package.json"));
  if (name !== "labo-smart-home-coordinator") {
    throw new Error("Expected a sibling checkout of labo-smart-home-coordinator.");
  }
  await access(join(adjacentCoordinatorRoot, "dist", "index.js"));
  return { root: adjacentCoordinatorRoot, version };
};

const resolvedCoordinatorPackage = async (consumerDir) => {
  const nestedPath = join(
    consumerDir,
    "node_modules",
    "node-red-contrib-lsh-logic",
    "node_modules",
    "labo-smart-home-coordinator",
    "package.json",
  );
  const nestedPackage = await readOptionalJsonFile(nestedPath);
  if (nestedPackage !== null) {
    return { path: nestedPath, packageJson: nestedPackage };
  }

  const rootPath = join(consumerDir, "node_modules", "labo-smart-home-coordinator", "package.json");
  return { path: rootPath, packageJson: await readJsonFile(rootPath) };
};

const main = async () => {
  await ensureBuildExists();
  const tempRoot = await mkdtemp(join(tmpdir(), "node-red-lsh-logic-package-"));
  try {
    const packagesDir = join(tempRoot, "packages");
    const consumerDir = join(tempRoot, "consumer");
    await mkdir(packagesDir);
    await mkdir(consumerDir);

    const localCoordinator = await localCoordinatorPackage();
    const coordinatorTarball =
      localCoordinator === null ? null : await pack(localCoordinator.root, packagesDir);
    const tarball = await pack(root, packagesDir);
    const manifest = await run(
      process.execPath,
      ["scripts/verify-package-contents.mjs", "--with-doc-links"],
      {
        env: { ...process.env, LSH_PACKAGE_ARCHIVE: tarball },
      },
    );
    process.stdout.write(manifest.stdout);

    await writeFile(join(consumerDir, "package.json"), JSON.stringify({ private: true }, null, 2));
    const tarballs = coordinatorTarball === null ? [tarball] : [tarball, coordinatorTarball];
    await install(consumerDir, ...tarballs);

    await access(
      join(consumerDir, "node_modules", "node-red-contrib-lsh-logic", "dist", "lsh-logic.html"),
    );
    await access(
      join(
        consumerDir,
        "node_modules",
        "node-red-contrib-lsh-logic",
        "dist",
        "lsh-actuator-sync.html",
      ),
    );
    await access(
      join(
        consumerDir,
        "node_modules",
        "node-red-contrib-lsh-logic",
        "dist",
        "lsh-external-state.html",
      ),
    );
    const installedCoordinator = await resolvedCoordinatorPackage(consumerDir);
    if (localCoordinator !== null) {
      if (installedCoordinator.packageJson.version !== localCoordinator.version) {
        throw new Error(
          `Node-RED package resolved coordinator ${installedCoordinator.packageJson.version} ` +
            `from ${installedCoordinator.path}, but local coordinator is ${localCoordinator.version}. ` +
            "Update the dependency range before release.",
        );
      }
    }
    await run(
      process.execPath,
      [
        "--eval",
        `
          const register = require("node-red-contrib-lsh-logic");
          if (typeof register !== "function") throw new Error("missing Node-RED register export");
          if (typeof register.LshLogicNode !== "function") throw new Error("missing runtime export");
          const ports = ["LshCommands", "OtherActorCommands", "Alerts", "Configuration", "Debug"];
          if (ports.some((name, index) => register.NodeOutput?.[name] !== index)) {
            throw new Error("unexpected NodeOutput port mapping");
          }
          const syncRegister = require("node-red-contrib-lsh-logic/dist/lsh-actuator-sync.js");
          if (typeof syncRegister !== "function") throw new Error("missing sync register export");
          if (typeof syncRegister.LshActuatorSyncNode !== "function") throw new Error("missing sync runtime export");
          const externalStateRegister = require("node-red-contrib-lsh-logic/dist/lsh-external-state.js");
          if (typeof externalStateRegister !== "function") throw new Error("missing external-state register export");
          if (typeof externalStateRegister.LshExternalStateNode !== "function") throw new Error("missing external-state runtime export");
          const runtimeHelpers = require("node-red-contrib-lsh-logic/dist/node-red-runtime.js");
          if (typeof runtimeHelpers.normalizeBooleanState !== "function") throw new Error("missing shared runtime helpers");
        `,
      ],
      { cwd: consumerDir },
    );

    const coordinatorNote =
      localCoordinator === null ? "" : ` with local coordinator ${localCoordinator.version}`;
    if (process.env.LSH_PACKAGE_OUTPUT) {
      await mkdir(process.env.LSH_PACKAGE_OUTPUT, { recursive: true });
      await copyFile(tarball, join(process.env.LSH_PACKAGE_OUTPUT, basename(tarball)));
    }
    console.log(`Verified local Node-RED package install from ${tarball}${coordinatorNote}`);
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
};

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
