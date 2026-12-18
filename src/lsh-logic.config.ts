/**
 * @file Node-RED editor configuration normalization.
 *
 * Static coordinator options are delegated to `labo-smart-home-coordinator` so
 * the wrapper cannot drift from the standalone CLI/library validation rules.
 * Node-RED-only fields stay here because they describe context exports and
 * editor storage rather than LSH runtime behavior.
 */

import { normalizeCoordinatorOptions } from "labo-smart-home-coordinator";
import type { SystemConfig } from "labo-smart-home-coordinator";

import {
  isContextId,
  normalizeContextName,
  normalizeContextPath,
  normalizeRequiredString,
} from "./node-red-runtime";
import type { LshLogicNodeDef } from "./types";

type OptionalContextName = LshLogicNodeDef["exposeStateContext"];
const normalizeOptionalContextName = (value: unknown, fieldName: string): OptionalContextName => {
  if (value === "none" || value === "flow" || value === "global") {
    return value;
  }
  throw new Error(`${fieldName} must be none, flow or global.`);
};

const normalizeContextKey = (value: string, field: string, scope: OptionalContextName): string =>
  scope === "none" ? String(value ?? "").trim() : normalizeContextPath(value, field);

/**
 * Normalizes the Node-RED configuration object saved by the editor.
 */
export const normalizeNodeConfig = (
  config: LshLogicNodeDef,
): LshLogicNodeDef & { systemConfig: SystemConfig } => {
  const coordinatorOptions = normalizeCoordinatorOptions({
    homieBasePath: config.homieBasePath,
    lshBasePath: config.lshBasePath,
    serviceTopic: config.serviceTopic,
    protocol: config.protocol,
    subscriptionQos: config.subscriptionQos,
    otherDevicesPrefix: config.otherDevicesPrefix,
    clickTimeout: config.clickTimeout,
    clickCleanupInterval: config.clickCleanupInterval,
    watchdogInterval: config.watchdogInterval,
    interrogateThreshold: config.interrogateThreshold,
    pingTimeout: config.pingTimeout,
    initialStateTimeout: config.initialStateTimeout,
  });
  const exposeStateContext = normalizeOptionalContextName(
    config.exposeStateContext,
    "State Context",
  );
  const exportTopics = normalizeOptionalContextName(config.exportTopics, "Topic Export Context");
  const exposeConfigContext = normalizeOptionalContextName(
    config.exposeConfigContext,
    "Config Context",
  );
  const otherActorsContext = normalizeContextName(
    config.otherActorsContext,
    "Other Actors Context",
  );

  const normalized = {
    ...config,
    ...coordinatorOptions,
    exposeStateContext,
    exportTopics,
    exposeConfigContext,
    otherActorsContext,
    otherDevicesPrefix: normalizeContextPath(
      coordinatorOptions.otherDevicesPrefix,
      "External State Prefix",
    ),
    systemConfigJson: normalizeRequiredString(config.systemConfigJson, "System Config JSON"),
    exposeStateKey: normalizeContextKey(
      config.exposeStateKey,
      "State Context Key",
      exposeStateContext,
    ),
    exportTopicsKey: normalizeContextKey(config.exportTopicsKey, "Topic Context Key", exportTopics),
    exposeConfigKey: normalizeContextKey(
      config.exposeConfigKey,
      "Config Context Key",
      exposeConfigContext,
    ),
  };

  // Node-RED stores the latest value at each destination. A collision would
  // silently replace the settings or subscriptions as soon as state changes.
  const destinations = new Map<string, string>();
  const systemConfig = parseSystemConfigJson(normalized.systemConfigJson, (name) => {
    destinations.set(
      `${otherActorsContext}.${normalized.otherDevicesPrefix}.${name}`,
      "External State",
    );
  });
  for (const [scope, field] of [
    [exposeStateContext, "exposeStateKey"],
    [exportTopics, "exportTopicsKey"],
    [exposeConfigContext, "exposeConfigKey"],
  ] as const) {
    if (scope === "none") continue;
    const destination = scope + "." + normalized[field];
    for (const [other, previous] of destinations) {
      if (
        destination === other ||
        destination.startsWith(other + ".") ||
        other.startsWith(destination + ".")
      ) {
        throw new Error(
          `${previous} and ${field} overlap at ${other} and ${destination}. Choose separate keys.`,
        );
      }
    }
    destinations.set(destination, field);
  }
  return { ...normalized, systemConfig };
};

/**
 * Parses the inline JSON edited in Node-RED.
 */
export const parseSystemConfigJson = (
  jsonText: string,
  onExternalActor?: (name: string) => void,
): SystemConfig => {
  try {
    return JSON.parse(jsonText, (key, value: unknown) => {
      // Only the adapter needs an external name to fit a context path segment.
      if (key === "otherActors" && Array.isArray(value)) {
        for (const name of value) {
          if (typeof name !== "string" || !isContextId(name))
            throw new Error(`Invalid otherActors name '${name}'. Use an ID such as living_room.`);
          onExternalActor?.(name);
        }
      }
      return value;
    }) as SystemConfig;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    throw new Error(`System Config JSON is not valid JSON: ${error.message}`, { cause: error });
  }
};
