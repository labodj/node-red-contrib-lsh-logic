import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createContext, runInContext } from "node:vm";

import { LaboSmartHomeCoordinator } from "labo-smart-home-coordinator";
import type { SystemConfig } from "labo-smart-home-coordinator";
import { normalizeNodeConfig, parseSystemConfigJson } from "../lsh-logic.config";
import type { LshLogicNodeDef } from "../types";

type EditorValidator = (this: Record<string, unknown>, value: unknown) => boolean;
type EditorDefinition = {
  defaults: Record<string, { validate?: EditorValidator; value: unknown }>;
  oneditprepare: () => void;
  oneditsave: () => void;
  oneditcancel: () => void;
};

const loadEditorDefinition = (filename: string) => {
  const source = readFileSync(join(__dirname, "..", filename), "utf8");
  const script = source.match(/<script type="text\/javascript">([\s\S]*?)<\/script>/u)?.[1];
  if (!script) {
    throw new Error(`Missing editor script in ${filename}`);
  }

  const registrations = new Map<string, EditorDefinition>();
  const context = createContext({
    TextEncoder,
    RED: {
      nodes: {
        registerType: (name: string, definition: EditorDefinition) => {
          registrations.set(name, definition);
        },
      },
    },
    $: () => ({ length: 0, val: () => undefined }),
  });
  runInContext(script, context);

  return { context, registrations, source };
};

const getValidator = (definition: EditorDefinition, property: string): EditorValidator => {
  const validator = definition.defaults[property]?.validate;
  if (!validator) {
    throw new Error(`Missing editor validator for ${property}`);
  }
  return validator;
};

describe("Node-RED editor HTML", () => {
  it.each([
    ...[
      { selection: { actuators: "all" }, expected: true },
      { selection: {}, expected: false },
      { selection: { actuators: [] }, expected: false },
      { selection: { actuators: [1, 1] }, expected: false },
      { selection: { actuators: ["1"] }, expected: false },
      { selection: { actuators: "all", allActuators: true }, expected: false },
    ].map(({ selection, expected }) => ({
      name: JSON.stringify(selection),
      config: {
        devices: [
          { name: "a", longClickButtons: [{ id: 1, actors: [{ name: "b", ...selection }] }] },
          { name: "b" },
        ],
      },
      expected,
    })),
    {
      name: "accepts an external target by itself",
      config: { devices: [{ name: "a", longClickButtons: [{ id: 1, otherActors: ["lamp"] }] }] },
      expected: true,
    },
    {
      name: "accepts the maximum uint8 actuator id",
      config: {
        devices: [
          {
            name: "a",
            longClickButtons: [
              {
                id: 255,
                actors: [{ name: "b", actuators: [255] }],
              },
            ],
          },
          { name: "b" },
        ],
      },
      expected: true,
    },
    {
      name: "rejects a whitespace-only secondary actor",
      config: {
        devices: [{ name: "panel", longClickButtons: [{ id: 1, otherActors: [" "] }] }],
      },
      expected: false,
    },
    {
      name: "rejects a button id outside uint8",
      config: {
        devices: [{ name: "a", longClickButtons: [{ id: 256, otherActors: ["lamp"] }] }],
      },
      expected: false,
    },
    {
      name: "rejects an actuator id outside uint8",
      config: {
        devices: [
          {
            name: "a",
            longClickButtons: [
              {
                id: 1,
                actors: [{ name: "b", actuators: [256] }],
              },
            ],
          },
          { name: "b" },
        ],
      },
      expected: false,
    },
  ])("keeps system config validation in sync: $name", async ({ config, expected }) => {
    const { registrations } = loadEditorDefinition("lsh-logic.html");
    const editorDefinition = registrations.get("lsh-logic");
    if (!editorDefinition) {
      throw new Error("lsh-logic editor was not registered");
    }

    const editorAccepts = getValidator(editorDefinition, "systemConfigJson").call(
      {},
      JSON.stringify(config),
    );
    const coordinator = new LaboSmartHomeCoordinator({
      systemConfig: config as unknown as SystemConfig,
    });
    let runtimeAccepts = true;
    try {
      await coordinator.start();
      await coordinator.flush();
    } catch {
      runtimeAccepts = false;
    } finally {
      await coordinator.stop();
    }

    expect(editorAccepts).toBe(expected);
    expect(runtimeAccepts).toBe(expected);
  });

  it("keeps editor helpers scoped and the large forms collapsed", () => {
    const logic = loadEditorDefinition("lsh-logic.html");
    const actuatorSync = loadEditorDefinition("lsh-actuator-sync.html");
    const externalState = loadEditorDefinition("lsh-external-state.html");

    expect(runInContext("typeof validatePositiveNumber", logic.context)).toBe("undefined");
    for (const [source, basic, advanced] of [
      [logic.source, "node-input-name", "node-input-topicPreview"],
      [actuatorSync.source, "Coordinator Context", "node-input-qos"],
      [externalState.source, "Coordinator Context", "node-input-acceptRetained"],
    ] as const) {
      const sections = Array.from(source.matchAll(/<details\b([^>]*)>([\s\S]*?)<\/details>/gu));
      const isOpen = (field: string) => {
        const section = sections.find(([, , body]) => body?.includes(field));
        expect(section).toBeDefined();
        return /\bopen\b/u.test(section?.[1] ?? "");
      };
      expect(isOpen(basic)).toBe(true);
      expect(isOpen(advanced)).toBe(false);
    }
    expect(logic.source).toContain("node-text-editor lsh-system-config-editor");
    expect(logic.source).not.toContain("node-input-insertDevice");
    expect(logic.source).not.toContain("node-input-insertLongClick");
    expect(logic.source).not.toContain("additionalProperties=false");
  });

  it("checks manually edited service topics against device channels", () => {
    const node = loadEditorDefinition("lsh-logic.html").registrations.get("lsh-logic");
    if (!node) throw new Error("Missing editor");
    const validate = getValidator(node, "serviceTopic");
    const settings = {
      homieBasePath: "homie/5/",
      lshBasePath: "LSH/",
      systemConfigJson: JSON.stringify({ devices: [{ name: "hall" }] }),
    };
    for (const topic of ["LSH/hall/IN", "LSH/hall/state", "homie/5/hall/$state"]) {
      expect(validate.call(settings, topic)).toBe(false);
    }
    expect(validate.call(settings, "LSH/ping")).toBe(true);
    expect(
      getValidator(node, "systemConfigJson").call(
        { ...settings, serviceTopic: "LSH/hall/state" },
        settings.systemConfigJson,
      ),
    ).toBe(true);
  });

  it("checks both startup delays when editing a node by hand", () => {
    const node = loadEditorDefinition("lsh-logic.html").registrations.get("lsh-logic");
    if (!node) throw new Error("Missing editor");
    const ping = getValidator(node, "pingTimeout");
    const replay = getValidator(node, "initialStateTimeout");
    expect(replay.call({ pingTimeout: 46_356.092 }, "2101127.055")).toBe(true);
    expect(ping.call({ initialStateTimeout: 2_147_483 }, "0.147")).toBe(true);
    expect(ping.call({ initialStateTimeout: 2_147_483 }, "0.148")).toBe(false);
    expect(replay.call({ pingTimeout: 0.148 }, 2_147_483)).toBe(false);
  });

  it("validates only the active external-state mapping fields", () => {
    const { registrations } = loadEditorDefinition("lsh-external-state.html");
    const definition = registrations.get("lsh-external-state");
    if (!definition) {
      throw new Error("lsh-external-state editor was not registered");
    }

    const prefix = getValidator(definition, "prefix");
    const actorName = getValidator(definition, "actorName");
    const actorProperty = getValidator(definition, "actorNameProperty");

    expect(prefix.call({ prefixSource: "manual" }, "")).toBe(false);
    expect(prefix.call({ prefixSource: "config" }, "")).toBe(true);
    expect(actorName.call({ actorNameSource: "config" }, "")).toBe(false);
    expect(actorName.call({ actorNameSource: "msg" }, "")).toBe(true);
    expect(actorProperty.call({ actorNameSource: "msg" }, "")).toBe(false);
    expect(actorProperty.call({ actorNameSource: "config" }, "")).toBe(true);
  });
});

// Drive the registered editor callbacks, including the native textarea fallback.
const openStackEditor = () => {
  const { context, registrations } = loadEditorDefinition("lsh-logic.html");
  const definition = registrations.get("lsh-logic");
  if (!definition) throw new Error("Missing editor");
  const node: Record<string, unknown> = {};
  const values: Record<string, unknown> = Object.fromEntries(
    Object.entries(definition.defaults).map(([field, settings]) => [field, settings.value]),
  );
  const handlers = new Map<string, () => void>();
  const messages = new Map<string, string>();
  class Element {
    constructor(private readonly field: string) {}
    val(...args: unknown[]) {
      if (!args.length) return values[this.field];
      values[this.field] = args[0];
      return this;
    }
    text(value: string) {
      messages.set(this.field, value);
      return this;
    }
    on(event: string, handler: () => void) {
      handlers.set(this.field + "/" + event, handler);
      return this;
    }
    noop() {
      return this;
    }
    hide = this.noop;
    show = this.noop;
    addClass = this.noop;
    removeClass = this.noop;
    trigger = this.noop;
    prop = this.noop;
    append = this.noop;
    appendTo = this.noop;
    empty = this.noop;
    toggle = this.noop;
  }
  context.$ = (selector: string) => new Element(selector.replace(/^#node-input-/u, ""));
  context.FileReader = class {
    result = "";
    onload?: () => void;
    readAsText(json: string) {
      this.result = json;
      this.onload?.();
    }
  };
  definition.oneditprepare.call(node);
  const event = (id: string, target?: object) => {
    const handler = handlers.get(id);
    if (!handler) throw new Error("Missing editor callback " + id);
    handler.call(target);
  };
  return {
    values,
    validate: (key: string) => getValidator(definition, key).call(node, values[key]),
    cancel: () => definition.oneditcancel.call(node),
    load: (file: unknown) => event("stackConfigFile/change", { files: [JSON.stringify(file)] }),
    apply: () => event("applyStackConfig/click"),
    discard: () => event("discardStackConfig/click"),
    feedback: () => messages.get("stackConfigFeedback"),
    refresh: () => event("systemConfigJson/input change"),
    messages,
    save: () => {
      definition.oneditsave.call(node);
      return node;
    },
  };
};

it("revalidates linked fields against unsaved values, then clears them on cancel", () => {
  const { values, validate, cancel } = openStackEditor();
  Object.assign(values, {
    exposeStateContext: "global",
    exposeConfigContext: "global",
    exposeStateKey: "live",
    exposeConfigKey: "live",
    initialStateTimeout: 2_147_481,
    pingTimeout: 3,
  });
  expect(validate("exposeStateKey")).toBe(false);
  expect(validate("exposeConfigKey")).toBe(false);
  expect(validate("exportTopicsKey")).toBe(true);
  expect(validate("initialStateTimeout")).toBe(false);
  expect(validate("pingTimeout")).toBe(false);
  values.exposeConfigKey = "config";
  values.pingTimeout = 1;
  expect(validate("exposeStateKey")).toBe(true);
  expect(validate("initialStateTimeout")).toBe(true);
  values.exposeConfigKey = "live";
  values.pingTimeout = 3;
  cancel();
  expect(validate("exposeStateKey")).toBe(true);
  expect(validate("initialStateTimeout")).toBe(true);
});

const generatedDirs: string[] = process.env.LSH_GENERATED_DIRS
  ? JSON.parse(process.env.LSH_GENERATED_DIRS)
  : [];
for (const generatedDir of generatedDirs) {
  it(`imports ${generatedDir} with the same options and subscriptions as the CLI`, () => {
    const stack = JSON.parse(readFileSync(join(generatedDir, "lsh-stack-config.json"), "utf8")) as {
      coordinator: {
        options: { homieBasePath: string; subscriptionQos: Record<string, number> };
        systemConfig: unknown;
      };
      controllers: Record<string, { deviceName: string; topics: Record<string, string> }>;
    };
    const flow = JSON.parse(
      readFileSync(join(generatedDir, "node-red-flow.json"), "utf8"),
    ) as Record<string, unknown>[];
    const generated = flow.find((node) => node.type === "lsh-logic");
    if (!generated) throw new Error("Missing LSH Logic in generated flow");
    const editor = openStackEditor();
    editor.load(stack);
    expect(editor.feedback()).toContain("Review before applying");
    editor.apply();
    const settings = normalizeNodeConfig({
      ...editor.values,
      ...editor.save(),
    } as unknown as LshLogicNodeDef);
    const systemConfig = parseSystemConfigJson(settings.systemConfigJson);
    expect(systemConfig).toEqual(stack.coordinator.systemConfig);
    for (const [field, value] of Object.entries(generated)) {
      if (!["id", "type", "z", "x", "y", "wires", "systemConfigJson"].includes(field))
        expect(settings).toHaveProperty(field, value);
    }
    const runtime = new LaboSmartHomeCoordinator({ ...settings, systemConfig });
    const expected: Record<string, unknown> = {};
    const { homieBasePath, subscriptionQos } = stack.coordinator.options;
    const [first] = systemConfig.devices;
    if (!first) throw new Error("Missing device in generated example");
    const example = homieBasePath + first.name + "/$state";
    expect(editor.messages.get("homieExample")).toBe(example);
    expect(runtime.getSubscriptions()).toHaveProperty([example], {
      qos: subscriptionQos.homieState,
    });
    for (const { deviceName, topics } of Object.values(stack.controllers)) {
      for (const [field, topic] of Object.entries(topics)) {
        if (field !== "input") expected[topic] = { qos: subscriptionQos[field] };
      }
      expected[homieBasePath + deviceName + "/$state"] = { qos: subscriptionQos.homieState };
    }
    expect(runtime.getSubscriptions()).toEqual(expected);
  });
}

describe("Generated stack import", () => {
  const settings = {
    lshBasePath: "house/",
    homieBasePath: "building/5/",
    serviceTopic: "house/ping",
    protocol: "msgpack",
    otherDevicesPrefix: "lights",
    exposeStateContext: "flow",
    exposeStateKey: "live",
    exportTopics: "global",
    exportTopicsKey: "channels",
    exposeConfigContext: "flow",
    exposeConfigKey: "snapshot",
    otherActorsContext: "flow",
    clickTimeout: 0.25,
    clickCleanupInterval: 12,
    watchdogInterval: 22,
    interrogateThreshold: 40,
    pingTimeout: 1.5,
    initialStateTimeout: 3,
  };
  const makeStack = (fields: Record<string, unknown>) => {
    const {
      exposeStateContext,
      exposeStateKey,
      exportTopics,
      exportTopicsKey,
      exposeConfigContext,
      exposeConfigKey,
      otherActorsContext,
      systemConfig = { devices: [{ name: "hall" }] },
      ...options
    } = fields;
    return {
      schema: "lsh-stack-config/v3",
      coordinator: { systemConfig, options: { subscriptionQos: { state: 0 }, ...options } },
      nodeRed: {
        lshLogic: {
          exposeStateContext,
          exposeStateKey,
          exportTopics,
          exportTopicsKey,
          exposeConfigContext,
          exposeConfigKey,
          otherActorsContext,
        },
      },
    };
  };

  it("previews the active form and clears stale lifecycle topics", () => {
    const editor = openStackEditor();
    const example = () => editor.messages.get("homieExample");
    editor.values.systemConfigJson = '{"devices":[{"name":"kitchen"},{"name":"cellar"}]}';
    editor.refresh();
    expect(example()).toBe("homie/5/kitchen/$state");
    editor.load(makeStack(settings));
    expect(example()).toBe("homie/5/kitchen/$state");
    editor.discard();
    expect(example()).toBe("homie/5/kitchen/$state");
    editor.load(makeStack(settings));
    editor.apply();
    expect(example()).toBe("building/5/hall/$state");
    editor.values.homieBasePath = "site/5/";
    editor.refresh();
    expect(example()).toBe("site/5/hall/$state");
    for (const invalid of [
      { homieBasePath: "site" },
      { serviceTopic: "site/5/hall/$state" },
      { systemConfigJson: "{" },
      { systemConfigJson: '{"devices":[]}' },
    ]) {
      const before = { ...editor.values };
      Object.assign(editor.values, invalid);
      editor.refresh();
      expect(example()).toBe("");
      Object.assign(editor.values, before);
      editor.refresh();
      expect(example()).toBe("site/5/hall/$state");
    }
  });

  it("rejects older and incomplete documents without inheriting unsaved values", () => {
    const editor = openStackEditor();
    const before = { ...editor.values };
    const stack = makeStack(settings);
    for (const invalid of [
      { ...stack, schema: "lsh-stack-config/v2" },
      { ...stack, nodeRed: {} },
      makeStack({ ...settings, protocol: undefined }),
    ]) {
      editor.load(stack);
      editor.load(invalid);
      editor.apply();
      expect(editor.values).toEqual(before);
      expect(editor.feedback()).not.toContain("Review before applying");
    }
  });

  it.each([
    ["exposeStateKey", "exportTopicsKey"],
    ["exposeStateKey", "exposeConfigKey"],
    ["exportTopicsKey", "exposeConfigKey"],
    ["exposeStateKey", "exportTopicsKey", "exposeConfigKey"],
  ])("rejects colliding context exports before touching the form (%s / %s)", (...keys) => {
    const editor = openStackEditor();
    const before = { ...editor.values };
    const values: Record<string, unknown> = {
      ...settings,
      systemConfigJson: '{"devices":[]}',
      exportTopics: "flow",
    };
    for (const key of keys) values[key] = " duplicate ";
    editor.load(makeStack(settings));
    editor.load(makeStack(values));
    expect(editor.feedback()).toContain("flow.duplicate");
    editor.apply();
    expect(editor.values).toEqual(before);
    expect(editor.save().subscriptionQos).toBeUndefined();
    const definition = loadEditorDefinition("lsh-logic.html").registrations.get("lsh-logic");
    if (!definition) throw new Error("Missing editor");
    for (const key of keys) {
      expect(getValidator(definition, key).call(values, "duplicate")).toBe(false);
    }
    expect(() => normalizeNodeConfig(values as unknown as LshLogicNodeDef)).toThrow(
      "flow.duplicate",
    );
  });

  it.each([
    ["lsh", "lsh.topics"],
    ["lsh.state", "lsh"],
    ["lsh[0]", "topics"],
  ])(
    "stops overlapping or ambiguous paths %s / %s before import",
    (exposeStateKey, exposeConfigKey) => {
      const values = {
        ...settings,
        exposeStateKey,
        exposeConfigKey,
        systemConfigJson: '{"devices":[]}',
      };
      const editor = openStackEditor();
      const before = { ...editor.values };
      editor.load(makeStack(values));
      editor.apply();
      expect(editor.values).toEqual(before);
      const definition = loadEditorDefinition("lsh-logic.html").registrations.get("lsh-logic")!;
      expect(getValidator(definition, "exposeStateKey").call(values, exposeStateKey)).toBe(false);
      expect(() => normalizeNodeConfig(values as unknown as LshLogicNodeDef)).toThrow();
    },
  );

  it.each(["lights", "lights.desk", "lights.desk.state"])(
    "keeps %s from replacing an external actor in the same store",
    (exposeStateKey) => {
      const systemConfig = {
        devices: [{ name: "hall", longClickButtons: [{ id: 1, otherActors: ["desk"] }] }],
      };
      const values = {
        ...settings,
        exposeStateKey,
        systemConfigJson: JSON.stringify(systemConfig),
      };
      const editor = openStackEditor();
      editor.load(makeStack({ ...settings, exposeStateKey, systemConfig }));
      expect(editor.feedback()).toContain("flow.lights.desk");
      const definition = loadEditorDefinition("lsh-logic.html").registrations.get("lsh-logic")!;
      const validate = getValidator(definition, "exposeStateKey");
      expect(validate.call(values, exposeStateKey)).toBe(false);
      expect(() => normalizeNodeConfig(values as unknown as LshLogicNodeDef)).toThrow(
        "flow.lights.desk",
      );
      for (const valid of [
        { ...values, otherActorsContext: "global" },
        { ...values, systemConfigJson: '{"devices":[]}' },
        { ...values, exposeStateKey: "lights.desk_lamp" },
      ]) {
        expect(validate.call(valid, valid.exposeStateKey)).toBe(true);
        expect(() => normalizeNodeConfig(valid as unknown as LshLogicNodeDef)).not.toThrow();
      }
    },
  );

  it("allows sibling keys", () => {
    const values = { ...settings, exposeStateKey: "lsh.live", exposeConfigKey: "lsh.config" };
    const editor = openStackEditor();
    editor.load(makeStack(values));
    editor.apply();
    expect(editor.values.exposeConfigKey).toBe("lsh.config");
  });

  it.each(["living room", "relay.a", "lamp[0]", "-lamp", "constructor"])(
    "requires a simple external actor ID for %s in both nodes",
    (name) => {
      const json = JSON.stringify({
        devices: [{ name: "hall", longClickButtons: [{ id: 1, otherActors: [name] }] }],
      });
      const definition = loadEditorDefinition("lsh-logic.html").registrations.get("lsh-logic")!;
      const external =
        loadEditorDefinition("lsh-external-state.html").registrations.get("lsh-external-state")!;
      expect(getValidator(definition, "systemConfigJson").call({}, json)).toBe(false);
      expect(getValidator(external, "actorName").call({ actorNameSource: "config" }, name)).toBe(
        false,
      );
      expect(() => parseSystemConfigJson(json)).toThrow("living_room");
    },
  );

  it("allows identical keys in different stores and disabled exports", () => {
    const editor = openStackEditor();
    const values = {
      ...settings,
      exposeStateKey: "shared",
      exportTopicsKey: "shared",
      exposeConfigKey: "shared",
      exposeConfigContext: "none",
    };
    editor.load(makeStack(values));
    editor.apply();
    expect(editor.values).toMatchObject(values);
    expect(() => normalizeNodeConfig(editor.values as unknown as LshLogicNodeDef)).not.toThrow();
  });

  it("stages the complete configuration before applying it", () => {
    const editor = openStackEditor();
    const before = { ...editor.values };
    editor.load(makeStack(settings));
    expect(editor.feedback()).toContain("Click timeout  0.25 s");
    expect(editor.values).toEqual(before);
    editor.discard();
    editor.apply();
    expect(editor.values).toEqual(before);
    editor.load(makeStack(settings));
    editor.apply();
    expect(editor.values).toMatchObject(settings);
    expect(JSON.parse(String(editor.values.systemConfigJson))).toEqual({
      devices: [{ name: "hall" }],
    });
    expect(editor.save().subscriptionQos).toEqual({ state: 0 });
  });

  it("rejects a topic that exceeds the byte limit only after adding the device", () => {
    const editor = openStackEditor();
    const before = { ...editor.values };
    editor.load(makeStack({ ...settings, lshBasePath: "è".repeat(32_762) + "/" }));
    expect(editor.feedback()).toContain("lshBasePath");
    editor.apply();
    expect(editor.values).toEqual(before);
  });

  it("normalizes duration strings before updating or saving the editor", () => {
    const editor = openStackEditor();
    editor.load(
      makeStack({
        ...settings,
        clickTimeout: "250ms",
        interrogateThreshold: "1.5m",
        watchdogInterval: "2s",
      }),
    );
    expect(editor.feedback()).toContain("Click timeout  0.25 s");
    editor.apply();
    expect(editor.values).toMatchObject({
      clickTimeout: 0.25,
      interrogateThreshold: 90,
      watchdogInterval: 2,
    });
  });

  it.each([
    { systemConfig: { devices: [{ name: "bad_id" }] } },
    { homieBasePath: "homie/4/" },
    { serviceTopic: "house/hall/IN" },
    { serviceTopic: "building/5/hall/$state" },
    { pingTimeout: 0 },
    { watchdogInterval: "600h" },
    { clickCleanupInterval: "0.5ms" },
    { initialStateTimeout: 2147483, pingTimeout: 0.2 },
    { clickTimeout: "0ms" },
    { clickTimeout: "250ms extra" },
    { systemConfig: null },
    { subscriptionQos: null },
    { exposeStateKey: " " },
    { protocol: "bad" },
    { otherActorsContext: "none" },
    { lshBasePath: "/bad/" },
    { subscriptionQos: { state: 3 } },
  ])("rejects a bad field without applying an older preview (%j)", (invalid) => {
    const editor = openStackEditor();
    const before = { ...editor.values };
    editor.load(makeStack(settings));
    editor.load(makeStack({ ...settings, ...invalid }));
    editor.apply();
    expect(editor.feedback()).not.toContain("Review before applying");
    expect(editor.values).toEqual(before);
    expect(editor.save().subscriptionQos).toBeUndefined();
  });
});

it("moves topic feedback to the conflicting field and clears it on a live edit", () => {
  const { values, validate, messages, refresh } = openStackEditor();
  values.systemConfigJson = JSON.stringify({ devices: [{ name: "kitchen" }] });
  values.serviceTopic = "LSH/kitchen/state";
  refresh();
  expect(validate("serviceTopic")).toBe(false);
  expect(validate("systemConfigJson")).toBe(true);
  expect(messages.get("serviceTopicValidation")).toMatch(/separate Service Topic/u);
  expect(messages.get("systemConfigValidation")).not.toContain("Valid LSH");
  values.lshBasePath = "Lab/";
  refresh();
  expect(validate("serviceTopic")).toBe(true);
  expect(messages.get("serviceTopicValidation")).toBe("");
  expect(messages.get("systemConfigValidation")).toContain("1 device)");
});

it("reports the first oversized path in validation order even when previews sort differently", () => {
  const { values, validate, messages, refresh } = openStackEditor();
  values.systemConfigJson = JSON.stringify({ devices: [{ name: "kitchen" }] });
  values.homieBasePath = "a".repeat(65_524) + "/5/";
  values.lshBasePath = "z".repeat(65_525) + "/";
  refresh();
  expect(validate("lshBasePath")).toBe(false);
  expect(messages.get("lshBasePathValidation")).toContain("65,535");
  values.lshBasePath = "LSH/";
  refresh();
  expect(validate("homieBasePath")).toBe(false);
  expect(messages.get("homieBasePathValidation")).toContain("65,535");
});
