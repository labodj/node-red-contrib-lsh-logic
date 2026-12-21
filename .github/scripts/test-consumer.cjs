// Run on stdin from the isolated installation of the tested tarball.
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { createRequire } = require("node:module");

// Resolve from the installed node's entry point. npm may keep another version at the root.
const fromNode = createRequire(require.resolve("node-red-contrib-lsh-logic"));
const dependency = "labo-smart-home-coordinator";
const expected = fromNode("../package.json").dependencies[dependency];
const installed = createRequire(fromNode.resolve(dependency))("../package.json");
assert.equal(installed.name, dependency);
assert.match(expected, /^\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/);
assert.equal(
  installed.version,
  expected,
  `Expected ${dependency}@${expected}, loaded ${installed.version}`,
);

const sent = [];
const node = Object.assign(new EventEmitter(), {
  send: (message) => sent.push(message),
  status() {},
  debug() {},
  warn() {},
  error: assert.fail,
});
let create;
const RED = {
  nodes: {
    createNode() {},
    registerType(_name, ctor) {
      create = ctor;
    },
  },
  util: { getMessageProperty: (message, key) => message[key] },
};
require("node-red-contrib-lsh-logic");
require("node-red-contrib-lsh-logic/dist/lsh-external-state")(RED);
const values = new Map();
node.context = () => ({ global: values });
create.call(node, {
  prefixSource: "manual",
  prefix: "test",
  storeContext: "global",
  configContext: "global",
  configKey: "lsh_config",
  actorNameSource: "msg",
  actorNameProperty: "topic",
  stateProperty: "payload",
});
node.emit("input", { topic: "lamp", payload: "ON" }, node.send, assert.ifError);
node.emit("close", () => {});
assert.equal(values.get("test.lamp.state"), true);
assert.equal(sent[0].payload, true);
