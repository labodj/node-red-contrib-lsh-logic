import type { NodeMessage } from "node-red";
import type { Node, NodeAPI } from "node-red";
import type { LshLogicNodeDef } from "../../types";

type MockContextStore = {
  get: jest.Mock;
  set: jest.Mock;
};

export type MockNodeInstance = jest.Mocked<
  Pick<Node, "on" | "send" | "log" | "warn" | "error" | "debug" | "status" | "context">
> & {
  id: string;
  type: string;
  z: string;
  name: string;
  __context: {
    flow: MockContextStore;
    global: MockContextStore;
  };
};

export const defaultNodeConfig: LshLogicNodeDef = {
  id: "test-node-id",
  type: "lsh-logic",
  name: "Test LSH Logic",
  z: "flow-id",
  homieBasePath: "homie/5/",
  lshBasePath: "LSH/",
  serviceTopic: "LSH/Node-RED/SRV",
  otherDevicesPrefix: "other_devices",
  otherActorsContext: "global",
  systemConfigJson: JSON.stringify({
    devices: [
      {
        name: "source",
        longClickButtons: [
          {
            id: 1,
            actors: [{ name: "target", allActuators: true, actuators: [] }],
            otherActors: ["zigbee_table_lamp"],
          },
        ],
      },
      { name: "target" },
    ],
  }),
  clickTimeout: 2,
  clickCleanupInterval: 30,
  watchdogInterval: 60,
  interrogateThreshold: 120,
  pingTimeout: 3,
  initialStateTimeout: 2,
  exposeStateContext: "none",
  exposeStateKey: "lsh_state",
  exportTopics: "none",
  exportTopicsKey: "lsh_topics",
  exposeConfigContext: "none",
  exposeConfigKey: "lsh_config",
  protocol: "json",
};

export function createMockNode(): MockNodeInstance {
  const flow = { get: jest.fn(), set: jest.fn() };
  const global = { get: jest.fn(), set: jest.fn() };

  return {
    id: "test-node-id",
    type: "lsh-logic",
    z: "flow-id",
    name: "Test LSH Logic",
    on: jest.fn(),
    send: jest.fn(),
    log: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
    status: jest.fn(),
    context: jest.fn().mockReturnValue({ flow, global }),
    __context: { flow, global },
  };
}

export function createMockRed(userDir = process.cwd()): NodeAPI {
  return {
    nodes: { createNode: jest.fn(), registerType: jest.fn() },
    util: {
      getMessageProperty: (msg: Record<string, unknown>, propertyPath: string): unknown =>
        propertyPath
          .replace(/^msg\./, "")
          .split(".")
          .reduce<unknown>(
            (currentValue, key) =>
              currentValue !== null && typeof currentValue === "object" && key in currentValue
                ? (currentValue as Record<string, unknown>)[key]
                : undefined,
            msg,
          ),
    },
    settings: { userDir },
  } as unknown as NodeAPI;
}

export function getRegisteredHandler<THandler>(
  node: MockNodeInstance,
  eventName: string,
): THandler {
  const registration = node.on.mock.calls.find(([event]) => event === eventName);
  if (!registration) {
    throw new Error(`Missing handler registration for '${eventName}'.`);
  }
  return registration[1] as THandler;
}

export async function flushMicrotasks(times = 3): Promise<void> {
  for (let i = 0; i < times; i++) {
    await Promise.resolve();
  }
}

export type InputHandler = (
  msg: NodeMessage,
  send: (msg: NodeMessage | Array<NodeMessage | NodeMessage[] | null>) => void,
  done: (err?: Error) => void,
) => void;

export const sendInput = (node: MockNodeInstance, msg: NodeMessage): jest.Mock => {
  const handler = getRegisteredHandler<InputHandler>(node, "input");
  const send = jest.fn();
  const done = jest.fn();

  handler(msg, send, done);

  expect(done).toHaveBeenCalledWith();
  return send;
};
