<p align="center">
  <img width="96" height="96" alt=""
    src="https://raw.githubusercontent.com/labodj/node-red-contrib-lsh-logic/main/assets/lsh-logic.svg">
</p>

<h1 align="center">LSH Logic for Node-RED</h1>

<p align="center">
  <a href="https://homieiot.github.io/"><img
    width="147" height="45" alt="Works with MQTT Homie" src="https://homieiot.github.io/img/works-with-homie.svg"></a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/node-red-contrib-lsh-logic"><img
    alt="npm" src="https://img.shields.io/npm/v/node-red-contrib-lsh-logic.svg"></a>
  <a href="https://flows.nodered.org/node/node-red-contrib-lsh-logic"><img
    alt="Node-RED Library" src="https://img.shields.io/badge/Node--RED-Library-8f0000.svg"></a>
  <a href="https://github.com/labodj/node-red-contrib-lsh-logic/actions/workflows/ci.yaml"><img
    alt="CI" src="https://github.com/labodj/node-red-contrib-lsh-logic/actions/workflows/ci.yaml/badge.svg?branch=main"></a>
  <a href="https://github.com/labodj/node-red-contrib-lsh-logic/releases/latest"><img
    alt="Latest Release" src="https://img.shields.io/github/v/release/labodj/node-red-contrib-lsh-logic?display_name=tag&amp;sort=semver"></a>
</p>

**Turn off the lights in several rooms with one long press at the front door.**
LSH Logic brings [Labo Smart Home](https://github.com/labodj/labo-smart-home)
controllers together in a Node-RED flow.

The node runs the [Coordinator](https://github.com/labodj/labo-smart-home-coordinator)
in your flow. It receives button presses and sends commands over MQTT.
Use one coordinator per group of controllers to avoid duplicate actions.

**[Install the nodes](#jump-install)** · [Connect a flow](#jump-basic-wiring) ·
[Configure an action](#jump-configure-the-node)

## When to Use It

Use this package if your controllers publish LSH messages through an
[ESP32 Bridge](https://github.com/labodj/lsh-bridge) or a compatible device.
Node-RED connects to the same MQTT broker as the bridges.

The main node handles presses across controllers. Two optional helpers let
you include devices such as a Zigbee bulb in the same flow.

- [External State](#jump-external-state-helper) remembers whether the bulb is on
  so a button can toggle it correctly.
- [Actuator Sync](#jump-actuator-sync-helper) can switch the relay that powers
  the bulb when its state changes in another app.

![LSH Logic node and its five outputs](https://raw.githubusercontent.com/labodj/node-red-contrib-lsh-logic/main/images/lsh-logic-node.webp)

<a id="jump-install"></a>

## Install

In a running [Node-RED instance](https://nodered.org/docs/getting-started/),
open **Manage palette → Install** and search for `node-red-contrib-lsh-logic`.
You can also install from your Node-RED user directory:

```bash
npm install node-red-contrib-lsh-logic
```

Use [Node.js 24 for a new Node-RED installation](https://nodered.org/docs/faq/node-versions).
The package itself supports Node.js 18 or newer. Node-RED 5 requires Node.js 22.9 or later.
If you have a launcher project, [import its disabled flow](https://github.com/labodj/labo-smart-home/blob/main/GETTING_STARTED.md#first-node-red-flow)
for a new installation. For an existing node, use **Import Stack Config** below.

<a id="jump-basic-wiring"></a>

## Basic Wiring

If you created an installation with the
[LSH launcher](https://github.com/labodj/labo-smart-home#quick-start),
the flow is already wired and contains your device configuration:

1. In Node-RED choose **Import → select a file** and open
   `generated/node-red-flow.json` from your installation.
2. Select your broker in both MQTT nodes. Review the imported tab, enable it,
   then click **Deploy**. Use one coordinator for this group of devices.
3. Look at the status below `lsh-logic` for the bridge and controller counts.
   To inspect topic subscriptions, connect a Debug node to output 4 as well
   as the existing MQTT input and deploy.

For a manually configured installation, wire the nodes as follows:

1. Wire `mqtt in` into `lsh-logic`.
2. Wire output 1 to `mqtt out` for LSH commands.
3. Wire output 2 to your non-LSH actor flow.
4. Wire output 3 to notifications or a debug node.
5. Wire output 4 back to the same `mqtt in` node for dynamic subscriptions.
6. Use output 5 while developing or diagnosing a flow.

![LSH Logic Flow](https://raw.githubusercontent.com/labodj/node-red-contrib-lsh-logic/main/images/logic-flow.webp)

Dynamic subscriptions are the recommended setup. Leave the `mqtt in` topic empty
and let `lsh-logic` keep the topic list aligned with the devices in the inline
System Config.

For a manual installation, import
[examples/lsh-logic.json](https://github.com/labodj/node-red-contrib-lsh-logic/blob/main/examples/lsh-logic.json).
Select your broker in both MQTT nodes (the example uses the hostname `mosquitto`).
In **System Config**, replace the sample devices `device1` and `device2` and their
action targets with your controller names and actuator IDs. Connect a Debug node
to output 4 before deploying. Its subscribe message should include
`LSH/<your-device>/state` with the default topic root.

<a id="jump-configure-the-node"></a>

## Configure the Node

Most installations touch two places:

- the Node-RED editor fields for MQTT paths, payload protocol, timing, and
  optional context exports;
- the inline **System Config** JSON, which lists LSH devices and long-click
  actions.

The editor checks the JSON, suggests completions and previews the MQTT topics.
To update an existing node from a launcher project, choose **Import Stack Config**
and select `generated/lsh-stack-config.json` (format `lsh-stack-config/v3`).
Check the proposed actions, timeouts and context keys before choosing
**Apply import** and **Done**. Importing the whole example flow would add
another coordinator. The editor flags conflicting context keys before applying
the import.

**Click Confirm Timeout** limits how long the node accepts a confirmation
from the controller. The default is 2 seconds. A valid confirmation triggers
the action immediately. The controller decides how long a button must be held.
The editor displays `250ms` as `0.25` seconds.

Multiple `lsh-logic` nodes can run in the same Node-RED runtime when each one
owns a distinct LSH stack, MQTT topic space, or isolated test flow. Keep their
context export keys separate when helpers read exported state or config: use
`flow` for self-contained flows, `global` when helper flows must share the same
coordinator exports, and `none` when no flow needs that optional export.

Start with a small config and add actions one at a time:

```json
{
  "devices": [
    {
      "name": "c1",
      "longClickButtons": [
        {
          "id": 1,
          "actors": [
            {
              "name": "j1",
              "actuators": "all"
            }
          ],
          "otherActors": ["zigbee_table_lamp"]
        }
      ]
    },
    {
      "name": "j1"
    }
  ]
}
```

That means: when device `c1` reports a long click on button `1`, toggle all
actuators on device `j1` and also emit an intent for `zigbee_table_lamp`.

## Outputs

| Output | Name                 | Typical destination                                         |
| ------ | -------------------- | ----------------------------------------------------------- |
| 1      | LSH Commands         | `mqtt out`, for commands to LSH devices and bridge service. |
| 2      | Other Actor Commands | User flows that translate generic intents to other systems. |
| 3      | Alerts               | Notifications, logs, metrics, or a debug node.              |
| 4      | Configuration        | The same upstream `mqtt in` node for dynamic subscriptions. |
| 5      | Debug                | Original inbound messages after successful processing.      |

The second output is deliberately protocol-neutral. The node emits the intended
state; your surrounding flow decides how a Zigbee light, Tasmota plug, Home
Assistant service, or local script should receive it.

<a id="jump-external-state-helper"></a>

## External State Helper

![LSH External State node](https://raw.githubusercontent.com/labodj/node-red-contrib-lsh-logic/main/images/lsh-external-state-node.webp)

Use `lsh-external-state` when a non-LSH actor appears in `otherActors` and the
coordinator must know its current boolean state before choosing a smart-toggle
direction. The helper accepts MQTT or flow messages from ESPHome, Zigbee2MQTT,
Shelly, Home Assistant, or custom integrations, normalizes the configured state
property to a boolean, and stores it as:

```text
<otherDevicesPrefix>.<actorName>.state
```

Retained MQTT state is accepted by default because this helper only stores
observed state; it does not command devices. Point **External State Store** at
the same context selected by the `lsh-logic` node in **Read External Actor
State**. The prefix can come from the exported `lsh_config.otherDevicesPrefix`,
which avoids mismatches when the main node uses a custom prefix.

Multiple `lsh-external-state` nodes can run in the same Node-RED instance. They
do not conflict when each instance stores a different actor, or when separated
flows intentionally use different context stores or prefixes.

For a manual installation, import
[examples/lsh-external-state.json](https://github.com/labodj/node-red-contrib-lsh-logic/blob/main/examples/lsh-external-state.json)

![External State Flow](https://raw.githubusercontent.com/labodj/node-red-contrib-lsh-logic/main/images/external-state-flow.webp)

<a id="jump-actuator-sync-helper"></a>

## Actuator Sync Helper

![LSH Actuator Sync node](https://raw.githubusercontent.com/labodj/node-red-contrib-lsh-logic/main/images/lsh-actuator-sync-node.webp)

Use `lsh-actuator-sync` when a smart device is powered through an LSH actuator
but can also be controlled from another app or system. The helper consumes those
external state updates, reads the selected `lsh-logic` context exports, and
emits a Homie `state/set` command only when the upstream LSH actuator needs to
be aligned.

The flow remains explicit: collect the external device state, use a Change node
or Function node to add `msg.deviceId` and `msg.actuatorId`, then wire the helper
output to the same MQTT output used for LSH commands. If you run more than one
`lsh-logic` node, give each one unique state/config export keys and point each
helper instance at the matching keys.

Multiple `lsh-actuator-sync` nodes can run side by side. The normal pattern is
one helper policy per downstream device, or per group of devices that share the
same retained-message, direction, cooldown and state-parsing rules.

For a manual installation, import
[examples/lsh-actuator-sync.json](https://github.com/labodj/node-red-contrib-lsh-logic/blob/main/examples/lsh-actuator-sync.json)

![Actuator Sync Flow](https://raw.githubusercontent.com/labodj/node-red-contrib-lsh-logic/main/images/actuator-sync-flow.webp)

## Runtime Behavior

The node is intentionally conservative. It reuses retained `conf` and `state`
snapshots, but it does not treat retained lifecycle traffic as proof that a
device is alive right now. Distributed clicks are confirmed only when target
state is authoritative, and recovery probes are rate-limited so an unreachable
device does not flood the broker.

The Node-RED status text stays compact: it reports coordinator state plus device
registry, bridge and controller reachability counts.

JSON payloads are the default. MsgPack is available when your firmware supports
it and the upstream `mqtt in` node preserves LSH payloads as Buffers.

## Documentation

The full documentation map lives in
[DOCS.md](https://github.com/labodj/node-red-contrib-lsh-logic/blob/main/DOCS.md).
Start there when you want configuration details, optional Homie discovery
guidance, dynamic subscription behavior, or the lifecycle contract.

If you are new to the wider LSH stack, the project-level starting points are:

- [LSH reference stack](https://github.com/labodj/labo-smart-home/blob/main/REFERENCE_STACK.md)
- [Getting started](https://github.com/labodj/labo-smart-home/blob/main/GETTING_STARTED.md)
- [Glossary](https://github.com/labodj/labo-smart-home/blob/main/GLOSSARY.md)
- [Troubleshooting](https://github.com/labodj/labo-smart-home/blob/main/TROUBLESHOOTING.md)

## Maintainer Notes

The published package supports Node.js 18 or newer. The local quality gate runs
type checking, linting, Markdown checks, formatting checks, package validation,
coverage, and a production dependency audit:

```bash
npm ci
npm run check
```

For the isolated network-click scenarios alone:

```bash
npm run test:network-clicks
```

These exercise the real wrapper and installed coordinator using synthetic Node-RED
messages in JSON and MessagePack: request/ACK/confirm, duplicate and retained
events, expired/replaced correlations and invalid targets. They never connect to
a broker or actuate hardware. Coordinator-only regressions, including a target
going offline after ACK, are tested in the coordinator repository; its fixes must
be released there before updating this package's dependency.

## Verify a download

For an immutable [release](https://github.com/labodj/node-red-contrib-lsh-logic/releases),
follow **Verify the download** in its notes before using the file.
The commands verify the attached npm tarball against the release, tag,
public commit and publishing workflow. CI also checks the signature and
exact tarball served by npm.

## License

Apache-2.0. See
[LICENSE](https://github.com/labodj/node-red-contrib-lsh-logic/blob/main/LICENSE).
