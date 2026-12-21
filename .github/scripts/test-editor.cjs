// Run from the temporary consumer directory with the release tarball installed.
const assert = require("node:assert/strict");
const express = require("express");
const { createServer } = require("node:http");
const { chromium } = require("playwright");
const RED = require("node-red");

async function smoke() {
  const app = express();
  const server = createServer(app);
  RED.init(server, {
    userDir: process.cwd(),
    httpAdminRoot: "/",
    httpNodeRoot: "/api",
    credentialSecret: false,
    safeMode: true,
    flowFile: "test-flows.json",
    logging: { console: { level: "error", metrics: false, audit: false } },
    telemetry: { enabled: false, updateNotification: false },
    editorTheme: { tours: false, projects: { enabled: false } },
    externalModules: {
      autoInstall: false,
      palette: { allowInstall: false },
      modules: { allowInstall: false },
    },
  });
  app.use("/", RED.httpAdmin);
  app.use("/api", RED.httpNode);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  await RED.start();
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  try {
    const page = await browser.newPage();
    const origin = "http://127.0.0.1:" + server.address().port;
    await page.route("**/*", (route) =>
      route
        .request()
        .url()
        .startsWith(origin + "/")
        ? route.continue()
        : route.abort(),
    );
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(origin);
    await page.waitForFunction(
      () => window.RED?.nodes?.getType?.("lsh-logic") && window.RED?.workspaces?.active?.(),
    );
    const id = await page.evaluate(() => {
      const type = "lsh-logic";
      const def = RED.nodes.getType(type);
      const n = {
        id: RED.nodes.id(),
        z: RED.workspaces.active(),
        type,
        x: 200,
        y: 120,
        outputs: def.outputs,
        inputs: def.inputs,
        _def: def,
        wires: [],
      };
      for (const [key, property] of Object.entries(def.defaults))
        n[key] = structuredClone(property.value);
      n.systemConfigJson = JSON.stringify({
        devices: [{ name: "kitchen", longClickButtons: [{ id: 1, otherActors: ["desk"] }] }],
      });
      RED.nodes.add(n);
      RED.editor.validateNode(n);
      RED.editor.edit(n);
      return n.id;
    });
    await page.waitForSelector("#node-input-name");
    await page.evaluate(() =>
      document.querySelectorAll("#dialog-form details").forEach((d) => (d.open = true)),
    );
    const service = page.locator("#node-input-serviceTopic");
    const error = page.locator("#node-input-serviceTopicValidation");
    const homie = page.locator("#node-input-homieBasePath");
    const example = page.locator("#node-input-homieExample");
    assert.equal(await example.innerText(), "homie/5/kitchen/$state");
    await homie.fill("site/5/");
    assert.equal(await example.innerText(), "site/5/kitchen/$state");
    await homie.fill("site");
    assert.equal(await example.textContent(), "");
    await homie.fill("homie/5/");
    await service.fill("LSH/kitchen/state");
    await service.blur();
    await error.waitFor({ state: "visible" });
    assert.equal(await example.textContent(), "");
    assert.match(await error.innerText(), /separate Service Topic/);
    assert.equal(await service.evaluate((input) => input.classList.contains("input-error")), true);
    assert.equal(
      await page
        .locator("#node-input-systemConfigJson")
        .evaluate((input) => input.classList.contains("input-error")),
      false,
    );
    const base = page.locator("#node-input-lshBasePath");
    // A paste into the base field must also clear the old Service Topic error before blur.
    await base.fill("Lab/");
    await error.waitFor({ state: "hidden" });
    assert.equal(await example.innerText(), "homie/5/kitchen/$state");
    assert.equal(await service.evaluate((input) => input.classList.contains("input-error")), false);
    await base.fill("LSH/");
    await error.waitFor({ state: "visible" });
    await service.fill("LSH/Node-RED/SRV");
    await error.waitFor({ state: "hidden" });

    await page.locator("#node-input-exposeStateContext").selectOption("global");
    const stateKey = page.locator("#node-input-exposeStateKey");
    const prefix = page.locator("#node-input-otherDevicesPrefix");
    const conflict = page.locator("#node-input-contextValidation");
    const invalid = (field) => field.evaluate((input) => input.classList.contains("input-error"));
    await stateKey.fill("other_devices");
    await conflict.waitFor({ state: "visible" });
    assert.match(await conflict.innerText(), /global\.other_devices\.desk/);
    assert.equal(await invalid(stateKey), true);
    await prefix.fill("external");
    await conflict.waitFor({ state: "hidden" });
    assert.equal(await invalid(stateKey), false);
    await prefix.fill("other_devices");
    await conflict.waitFor({ state: "visible" });
    await page.locator("#node-input-otherActorsContext").selectOption("flow");
    await conflict.waitFor({ state: "hidden" });
    assert.equal(await invalid(stateKey), false);
    assert.equal(await invalid(prefix), false);
    await page.locator("#node-dialog-ok").click();
    await page.waitForSelector("#node-input-name", { state: "detached" });
    assert.equal(await page.evaluate((id) => RED.nodes.node(id).valid, id), true);
    assert.deepEqual(errors, []);
    console.log("Editor passed with Node-RED", require("node-red/package.json").version);
  } finally {
    await browser.close();
    await RED.stop();
    server.close();
  }
}
smoke().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
