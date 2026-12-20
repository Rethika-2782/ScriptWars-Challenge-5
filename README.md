# GateCraft (Lite) — Digital Logic Simulator

A browser-based digital logic workbench built with pure Vanilla HTML, CSS, and JavaScript. No graph libraries, no frameworks.

## Features

- Fixed 40 px grid workspace rendered with DOM nodes and an SVG wire layer.
- Components: AND, OR, NOT, XOR, Toggle Input, LED Output, and an optional Clock Pulse.
- Place, drag, wire (click output pin → click input pin), and delete gates and wires.
- HIGH (1) / LOW (0) states shown on pins, wires, and LEDs in real time.
- Double-buffered tick simulation: Play, Pause, Single-Step, adjustable tick speed.
- Feedback circuits (SR-Latch) run without stack overflow.
- Export / import circuits as JSON, auto-save to `localStorage`.
- Presets: Load SR-Latch and Load Half Adder.

## Run

Open `index.html` in any modern browser. No build step, no dependencies.

## Screenshots

![Desktop workspace](docs/screenshot-desktop.jpg)
![Half Adder preset](docs/screenshot-halfadder.jpg)
![Mobile view](docs/screenshot-mobile.jpg)

## Tick Engine (double-buffered)

`stepSimulation()` never mutates a wire while it is still being read. It first computes every gate output into a `next` Map from the *previous* tick's wire values, then writes those outputs back, then propagates them onto wires:

```js
function stepSimulation() {
  const next = new Map();
  for (const g of gates.values()) {
    if (g.type === 'TOGGLE') next.set(g.id, g.toggleValue ? 1 : 0);
    else if (g.type === 'CLOCK') next.set(g.id, g.clockState ? 1 : 0);
    else if (g.type === 'LED') next.set(g.id, 0);
    else {
      const ins = g.inputPins.map(pid => {
        const w = inputWire.get(pid);
        return w ? (wires.get(w)?.value ? 1 : 0) : 0;   // reads previous tick
      });
      next.set(g.id, evaluateGate(g.type, ins));
    }
  }
  for (const [id, val] of next) { const g = gates.get(id); if (g) g.value = val; }
  for (const g of gates.values()) if (g.type === 'CLOCK') g.clockState = !g.clockState;
  for (const w of wires.values()) {
    const fg = gates.get(pinToGate.get(w.fromPin));
    w.value = fg ? (fg.value ? 1 : 0) : 0;            // writes next tick
  }
  ...
}
```

### README Question 01 — two ticks of the SR-Latch

Preset wiring (from `loadPresetSR`): g1 = S toggle, g2 = R toggle, g3 = OR (R NOR branch), g4 = NOT (Q), g5 = OR (S NOR branch), g6 = NOT (Qbar). Cross-coupling: `g4_out0 -> g5_in1` (Q feeds back) and `g6_out0 -> g3_in1` (Qbar feeds back).

Assume S = 1, R = 0, everything else 0 before tick 1.

**Tick 1** (reads previous wire values, all 0 except none yet):
- g1 (TOGGLE) → `next` = 1, g2 (TOGGLE) → 0.
- g3 (OR): inputs `w2` (g2, prev 0) + `w6` (g6, prev 0) = 0 → `next` = 0.
- g4 (NOT): input `w3` (g3, prev 0) = 0 → `next` = 1 (Q = 1).
- g5 (OR): inputs `w1` (g1, prev wire 0) + `w5` (g4, prev 0) = 0 → `next` = 0.
- g6 (NOT): input `w4` (g5, prev 0) = 0 → `next` = 1 (Qbar = 1).

After propagation: wires `w5` (Q→g5) and `w7` (Q→LED) become 1; `w6` (Qbar→g3) and `w8` (Qbar→LED) become 1. Transient state: both Q and Qbar are 1 this tick.

**Tick 2** (reads the values just propagated):
- g3 (OR): `w2` (g2 = 0) + `w6` (g6 prev = 1) = 1 → `next` = 1.
- g4 (NOT): `w3` (g3 prev = 0) = 0 → `next` = 1 (Q stays 1).
- g5 (OR): `w1` (g1 = 1) + `w5` (g4 prev = 1) = 1 → `next` = 1.
- g6 (NOT): `w4` (g5 prev = 0) = 0 → `next` = 1 (Qbar stays 1).

After propagation Q = 1, Qbar = 1. Over the following ticks the feedback settles and the latch ends in Q = 1, Qbar = 0, then holds while S = 1.

**What breaks if wire values are updated directly (no second buffer):** with a naive recursive `getOutput()`, evaluating g4 reads g5 which reads g4 again, recursing until `Maximum call stack size exceeded`. Even in a loop, writing `w.value` while still iterating gates would let a gate read a half-updated value from the same tick, so the output depends on gate order and the latch never settles to a consistent state. The `next` Map guarantees every gate reads the *previous* tick's values, so evaluation order cannot change the result.

## README Question 02 — deletion and ID safety

### Deleting a gate with 3 (or more) wires attached

`deleteGate(id)`:
1. Collects every wire whose `toPin` is in the gate's `inputPins` or whose `fromPin` is in the gate's `outputPins` into `toDelete`.
2. Calls `deleteWire(wid, false)` for each: removes it from `wires`, clears the matching entry in `inputWire`, and calls `rebuildIndexes()`.
3. Removes the gate's pins from `pins`.
4. Removes the gate from `gates`.
5. Removes the gate's DOM node (`g._el.remove()`), clears selection, and calls `renderWires()` so the SVG no longer draws the removed wires.

On screen: the gate disappears and every wire that touched it disappears; remaining wires keep their HIGH/LOW colouring. In state: no dangling references remain in `gates`, `pins`, `wires`, `pinToGate`, or `inputWire`.

### ID clash after import

`placeGate` never reuses an id: `newGateId()` increments `gateCounter` until `gates` does not contain `'g' + gateCounter`. On import, `importData` also raises the counters above the largest imported id:

```js
let maxG = 0, maxW = 0;
for (const gd of gList) { const m = String(gd.id).match(/^g(\d+)$/); if (m) maxG = Math.max(maxG, +m[1]); }
for (const wd of wList) { const m = String(wd.id).match(/^w(\d+)$/); if (m) maxW = Math.max(maxW, +m[1]); }
gateCounter = Math.max(gateCounter, maxG + 1);
wireCounter = Math.max(wireCounter, maxW + 1);
```

So a gate placed after an import always gets an id higher than any imported id, and `newGateId()` double-checks against the `gates` Map, preventing clashes even with non-numeric imported ids.

## JSON schema

```json
{
  "version": 1,
  "gates": [{ "id": "g1", "type": "AND", "x": 40, "y": 80, "toggleValue": false, "clockState": false, "value": 0 }],
  "wires": [{ "id": "w1", "fromPin": "g1_out0", "toPin": "g2_in0", "value": 0 }],
  "counters": { "gate": 2, "wire": 2 },
  "tick": 0
}
```

## License

MIT
