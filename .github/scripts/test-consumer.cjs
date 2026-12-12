// Run on stdin from the isolated installation of the tested tarball.
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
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
