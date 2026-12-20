# GateCraft (Lite) — Digital Logic Simulator

A fixed-grid digital logic workbench built with **Vanilla HTML, CSS, JavaScript and SVG**. No graph, UI, or simulation libraries are used.

## Run locally

Open `index.html` in a modern browser, or run a local static server:

```bash
python -m http.server 8000
```

Visit `http://localhost:8000`.

## Features

- AND, OR, NOT, XOR, Toggle Input and LED Output components.
- Fixed 40px grid with drag-to-move components.
- Click output pin → input pin to create a directed wire.
- Click a wire to delete it; delete a selected component with Delete / Backspace.
- HIGH / LOW wire, pin and LED state styling.
- Play, Pause, Single-Step and 1–20 ticks/second speed control.
- Half Adder and feedback SR-Latch presets.
- JSON export/import and localStorage auto-save.
- Monotonic ID generation after imports to prevent collisions.

## Checkpoint 1 — Workspace and wiring

The SVG board is split into `wireLayer` and `nodeLayer`. `renderWires()` draws cubic paths between output and input pin coordinates; `renderNodes()` creates SVG groups for each component. `handlePinClick()` implements output-first wiring. `removeWire()` removes a wire and its target value. `deleteNode()` removes every wire whose `from` or `to` pin belongs to the deleted node, deletes the associated wire values, clears selection/pending-wire state, and re-renders.

Components snap to the 40px grid through `snap()`. Pointer Events update the component transform while dragging; the wire layer is redrawn so connections follow the moved component.

## Checkpoint 2 — Feedback-safe tick engine

`stepSimulation()` uses two phases:

1. **Read / calculate:** Every gate reads only `previousWireValues` (the current `state.wireValues`) and writes its output into `nextOutputs`. No wire is changed in this phase.
2. **Propagate / commit:** A fresh `nextWireValues` object is built from `nextOutputs`, then committed to `state.wireValues` in one assignment. LED inputs are updated from that committed buffer.

This prevents recursive traversal and prevents a gate later in the node array from observing a value written earlier in the same tick. Feedback circuits therefore advance one discrete tick at a time rather than recursing until a stack overflow.

### Walking through the SR-Latch preset

The preset uses OR + NOT stages to express a NOR latch:

- `Q = NOT(S OR Qbar)`
- `Qbar = NOT(R OR Q)`

On a tick, the OR gates read the previous tick's `state.wireValues` for their two inputs. The NOT gates read the previous OR outputs. The resulting outputs are collected in `nextOutputs`. Only after every gate has been evaluated does the engine build and commit `nextWireValues`. On the next tick, the NOT outputs from the previous tick are now visible to the cross-coupled OR inputs. Once the latch reaches a stable state, the feedback values remain stable until Set or Reset changes.

If wire values were updated immediately inside the gate loop, evaluation would depend on node ordering: a gate evaluated later could see a new value while an earlier gate saw the old value. Feedback behavior would become order-dependent and inconsistent. The double buffer gives every gate a consistent snapshot for each tick.

> The preset is a pedagogical discrete-time latch. As with real cross-coupled NOR latches, simultaneous Set and Reset asserted is an invalid/forbidden input condition. Release inputs and single-step to observe the settled state.

## Checkpoint 3 — Persistence

The saved schema is:

```json
{
  "version": 1,
  "nodes": [
    { "id": "n1", "type": "TOGGLE", "x": 120, "y": 200, "value": 0 }
  ],
  "wires": [
    { "id": "w2", "from": "n1:out:0", "to": "n3:in:0" }
  ],
  "nextId": 4,
  "tick": 0
}
```

`save()` writes the board to `localStorage` after board mutations. `exportJSON()` downloads a JSON file. Import parses and validates node types, unique IDs, and wire pin references before replacing the current board.

After import, `importData()` scans all imported node and wire IDs for the largest numeric suffix and sets `state.nextId` to at least `maxSuffix + 1` (or the imported nextId if it is larger). The `uid()` function then allocates new IDs from that monotonic counter, avoiding collisions.

## Checkpoint questions

### Q1. Two ticks of an SR-Latch; why double buffering?

For each tick, `stepSimulation()` takes `state.wireValues` as `previousWireValues`. Each gate's inputs are looked up from that snapshot. Gate results go into `nextOutputs`; wire propagation is collected in a separate `nextWireValues` object. The engine commits the new map only after the full gate pass. On tick two, gates read the values committed after tick one. This lets the feedback network converge in discrete steps without recursion. In-place writes would make results depend on component iteration order.

### Q2. Delete a gate with three wires; imported ID collisions?

`deleteNode(nodeId)` finds all wires where the source or destination pin starts with the deleted node ID. It removes those wires from `state.wires`, deletes each destination entry from `state.wireValues`, clears selection and any pending output pin belonging to that node, then calls `render()`, `updateInspector()`, `updateSummary()` and `save()`. Thus there are no dangling graph references or SVG paths left on screen.

After JSON import, `importData()` computes the maximum numeric suffix among all imported node and wire IDs and advances `state.nextId` beyond it. `uid()` uses that counter for every subsequently created node or wire.

## Manual test checklist

- [ ] Place each of the six component types and drag them.
- [ ] Connect output to input; verify HIGH/LOW styling.
- [ ] Click a wire to remove it.
- [ ] Delete a component with multiple connected wires; verify all attached wires disappear.
- [ ] Load Half Adder; toggle A/B and use Single-Step to inspect Sum and Carry.
- [ ] Load SR-Latch; play or single-step to observe feedback settling.
- [ ] Change tick speed while running; verify the interval updates.
- [ ] Export JSON, clear the board, import the file, then add a new component; confirm IDs do not collide.
- [ ] Reload the page; verify localStorage restores the board.
- [ ] Check browser console for errors during placement, wiring, deletion and import/export.

## Screenshots and deployment

Capture the running app and add it to the repository, for example `screenshots/gatecraft-workspace.png`:

```markdown
![alt text](image-2.png)
![alt text](image.png)
```



