(() => {
  "use strict";
  const SVG_NS = "http://www.w3.org/2000/svg";
  const STORAGE_KEY = "gatecraft-lite-circuit-v1";
  const GRID = 40, BOARD_W = 1200, BOARD_H = 760;
  const $ = id => document.getElementById(id);
  const board = $("board"), wireLayer = $("wireLayer"), nodeLayer = $("nodeLayer");
  const state = { nodes: [], wires: [], wireValues: {}, selectedId: null, pendingOutput: null, nextId: 1, tick: 0, timer: null, speed: 4 };
  const inputCounts = { AND: 2, OR: 2, NOT: 1, XOR: 2, TOGGLE: 0, LED: 1 };
  const nodeSize = { w: 116, h: 76 };
  let toastTimer;

  function uid(prefix = "n") { return `${prefix}${state.nextId++}`; }
  function snap(v) { return Math.max(20, Math.min(BOARD_W - 20, Math.round(v / GRID) * GRID)); }
  function svg(tag, attrs = {}) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
    return el;
  }
  function showToast(message) {
    const el = $("toast"); el.textContent = message; el.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove("show"), 2300);
  }
  function pinId(nodeId, kind, index = 0) { return `${nodeId}:${kind}:${index}`; }
  function getNode(id) { return state.nodes.find(node => node.id === id); }
  function getInputPins(node) { return Array.from({ length: inputCounts[node.type] || 0 }, (_, i) => pinId(node.id, "in", i)); }
  function outputPin(node) { return pinId(node.id, "out", 0); }
  function getPinPosition(node, kind, index = 0) {
    const x = node.x, y = node.y;
    if (kind === "out") return { x: x + nodeSize.w / 2, y: y + (node.type === "TOGGLE" || node.type === "LED" ? 0 : 0) };
    const count = inputCounts[node.type] || 0;
    return { x: x - nodeSize.w / 2, y: y + (count === 1 ? 0 : (index === 0 ? -14 : 14)) };
  }
  function createNode(type, x, y, extras = {}) {
    const node = { id: uid(), type, x: snap(x), y: snap(y), value: 0, ...extras };
    state.nodes.push(node);
    return node;
  }
  function createWire(from, to) {
    if (state.wires.some(w => w.to === to)) { showToast("That input already has a wire. Remove it first."); return false; }
    if (state.wires.some(w => w.from === from && w.to === to)) return false;
    state.wires.push({ id: uid("w"), from, to });
    state.wireValues[to] = 0;
    render();
    save();
    return true;
  }
  function removeWire(wireId) {
    const index = state.wires.findIndex(w => w.id === wireId);
    if (index < 0) return;
    const [wire] = state.wires.splice(index, 1);
    delete state.wireValues[wire.to];
    if (state.pendingOutput && state.pendingOutput === wire.from) state.pendingOutput = null;
    render(); save(); updateSummary();
  }
  function deleteNode(nodeId) {
    const node = getNode(nodeId); if (!node) return;
    const removedWires = state.wires.filter(w => w.from.startsWith(`${nodeId}:`) || w.to.startsWith(`${nodeId}:`));
    removedWires.forEach(w => delete state.wireValues[w.to]);
    state.wires = state.wires.filter(w => !w.from.startsWith(`${nodeId}:`) && !w.to.startsWith(`${nodeId}:`));
    state.nodes = state.nodes.filter(n => n.id !== nodeId);
    if (state.selectedId === nodeId) state.selectedId = null;
    if (state.pendingOutput && state.pendingOutput.startsWith(`${nodeId}:`)) state.pendingOutput = null;
    render(); updateInspector(); updateSummary(); save();
    showToast(`Deleted ${node.type} and ${removedWires.length} connected wire(s).`);
  }
  function setSelected(id) {
    state.selectedId = id;
    renderNodes(); updateInspector();
  }
  function pointFromEvent(event) {
    const point = board.createSVGPoint(); point.x = event.clientX; point.y = event.clientY;
    const matrix = board.getScreenCTM();
    if (!matrix) return { x: 0, y: 0 };
    const local = point.matrixTransform(matrix.inverse());
    return { x: local.x, y: local.y };
  }
  function renderWires() {
    wireLayer.replaceChildren();
    for (const wire of state.wires) {
      const fromParts = wire.from.split(":"), toParts = wire.to.split(":");
      const source = getNode(fromParts[0]), target = getNode(toParts[0]);
      if (!source || !target) continue;
      const start = getPinPosition(source, "out");
      const end = getPinPosition(target, "in", Number(toParts[2]));
      const mid = Math.round((start.x + end.x) / 2);
      const value = state.wireValues[wire.to] || 0;
      const path = svg("path", { d: `M ${start.x} ${start.y} C ${mid} ${start.y}, ${mid} ${end.y}, ${end.x} ${end.y}`, class: `wire ${value ? "high" : "low"}`, "data-wire-id": wire.id });
      path.addEventListener("click", event => { event.stopPropagation(); removeWire(wire.id); showToast("Wire removed."); });
      wireLayer.append(path);
    }
    if (state.pendingOutput) {
      const parts = state.pendingOutput.split(":");
      const source = getNode(parts[0]);
      if (source) {
        const start = getPinPosition(source, "out");
        const path = svg("path", { d: `M ${start.x} ${start.y} l 50 0`, class: "wire pending" });
        wireLayer.append(path);
      }
    }
  }
  function renderNodes() {
    nodeLayer.replaceChildren();
    for (const node of state.nodes) {
      const group = svg("g", { class: `node ${node.type.toLowerCase()}${state.selectedId === node.id ? " selected" : ""}`, transform: `translate(${node.x},${node.y})`, "data-node-id": node.id });
      const body = svg("rect", { class: "body", x: -nodeSize.w / 2, y: -nodeSize.h / 2, width: nodeSize.w, height: nodeSize.h, rx: 10 });
      group.append(body);
      const title = svg("text", { class: "title", x: 0, y: -13 }); title.textContent = node.type === "TOGGLE" ? "TOGGLE INPUT" : node.type === "LED" ? "LED OUTPUT" : `${node.type} GATE`; group.append(title);
      const symbol = svg("text", { class: "symbol", x: 0, y: 18 });
      symbol.textContent = ({ AND: "∧", OR: "≥1", NOT: "¬", XOR: "⊕", TOGGLE: node.value ? "1" : "0", LED: "" })[node.type];
      if (node.type !== "LED") group.append(symbol);
      if (node.type === "LED") {
        const bulb = svg("circle", { class: `led-bulb ${node.value ? "high" : ""}`, cx: 0, cy: 13, r: 12 }); group.append(bulb);
        const val = svg("text", { class: "subtitle", x: 0, y: 37 }); val.textContent = node.value ? "HIGH · 1" : "LOW · 0"; group.append(val);
      } else {
        const subtitle = svg("text", { class: "subtitle", x: 0, y: 34 }); subtitle.textContent = node.type === "TOGGLE" ? "CLICK TO SWITCH" : `OUT: ${node.value ? "HIGH (1)" : "LOW (0)"}`; group.append(subtitle);
      }
      const inputPins = getInputPins(node);
      inputPins.forEach((id, index) => {
        const p = getPinPosition(node, "in", index), value = state.wireValues[id] || 0;
        const pin = svg("circle", { class: `pin ${value ? "high" : "low"}`, cx: p.x - node.x, cy: p.y - node.y, r: 5, "data-pin-kind": "in", "data-pin-index": index });
        group.append(pin);
        const label = svg("text", { class: "pin-label", x: p.x - node.x - 3, y: p.y - node.y - 9, "text-anchor": "middle" }); label.textContent = `A${index + 1}`; group.append(label);
      });
      if (node.type !== "LED") {
        const p = getPinPosition(node, "out");
        const pin = svg("circle", { class: `pin output ${node.value ? "high" : "low"}`, cx: p.x - node.x, cy: p.y - node.y, r: 5, "data-pin-kind": "out" }); group.append(pin);
      }
      group.addEventListener("click", event => {
        const pin = event.target.closest("[data-pin-kind]");
        if (pin) {
          event.stopPropagation();
          handlePinClick(node, pin.dataset.pinKind, Number(pin.dataset.pinIndex || 0));
          return;
        }
        event.stopPropagation();
        if (node.type === "TOGGLE") { node.value = node.value ? 0 : 1; propagateCurrentSources(); render(); save(); updateSummary(); }
        setSelected(node.id);
      });
      group.addEventListener("pointerdown", event => {
        if (event.target.closest("[data-pin-kind]")) return;
        if (node.type === "TOGGLE") return;
        event.stopPropagation();
        const start = pointFromEvent(event), initial = { x: node.x, y: node.y };
        group.setPointerCapture?.(event.pointerId);
        const move = moveEvent => {
          const current = pointFromEvent(moveEvent);
          node.x = snap(initial.x + current.x - start.x);
          node.y = snap(initial.y + current.y - start.y);
          group.setAttribute("transform", `translate(${node.x},${node.y})`);
          renderWires();
        };
        const up = () => {
          group.removeEventListener("pointermove", move);
          group.removeEventListener("pointerup", up);
          render(); save();
        };
        group.addEventListener("pointermove", move);
        group.addEventListener("pointerup", up, { once: true });
        setSelected(node.id);
      });
      nodeLayer.append(group);
    }
    $("componentCount").textContent = `${state.nodes.length} components`;
  }
  function render() { renderWires(); renderNodes(); updateSummary(); }
  function handlePinClick(node, kind, index) {
    if (kind === "out") {
      if (node.type === "LED") return;
      const id = outputPin(node);
      state.pendingOutput = state.pendingOutput === id ? null : id;
      $("wireStatus").textContent = state.pendingOutput ? `Output selected · choose an input pin` : "No connection selected";
      renderWires(); return;
    }
    if (!state.pendingOutput) { showToast("Select an output pin first."); return; }
    if (state.pendingOutput.split(":")[0] === node.id) { showToast("A gate cannot connect to its own input in this demo."); return; }
    const ok = createWire(state.pendingOutput, pinId(node.id, "in", index));
    if (ok) { state.pendingOutput = null; $("wireStatus").textContent = "Connection created"; simulateStep(); }
  }
  function evaluate(type, inputs) {
    switch (type) {
      case "AND": return inputs.length >= 2 && inputs.every(Boolean) ? 1 : 0;
      case "OR": return inputs.some(Boolean) ? 1 : 0;
      case "NOT": return inputs[0] ? 0 : 1;
      case "XOR": return inputs.filter(Boolean).length % 2;
      case "TOGGLE": return null;
      case "LED": return null;
      default: return 0;
    }
  }
  // Double-buffered engine: all gates read old wireValues; nextOutputs is
  // computed without mutating any wire, then nextWireValues is committed once.
  function stepSimulation() {
    const previousWireValues = state.wireValues;
    const nextOutputs = new Map();
    for (const node of state.nodes) {
      if (node.type === "TOGGLE") nextOutputs.set(node.id, node.value);
      else if (node.type !== "LED") {
        const inputs = getInputPins(node).map(pin => previousWireValues[pin] || 0);
        nextOutputs.set(node.id, evaluate(node.type, inputs));
      }
    }
    const nextWireValues = {};
    for (const wire of state.wires) {
      const sourceId = wire.from.split(":")[0];
      nextWireValues[wire.to] = nextOutputs.get(sourceId) || 0;
    }
    // Commit phase: no gate observes another gate's new value in this tick.
    for (const [nodeId, output] of nextOutputs) {
      const node = getNode(nodeId);
      if (node && output !== null) node.value = output;
    }
    state.wireValues = nextWireValues;
    for (const node of state.nodes) {
      if (node.type === "LED") {
        const pin = getInputPins(node)[0];
        node.value = nextWireValues[pin] || 0;
      }
    }
    state.tick++;
    $("tickCount").textContent = state.tick.toLocaleString();
    render();
  }
  function propagateCurrentSources() {
    // Toggle changes are reflected at the next simulation tick by design.
  }
  function play() {
    if (state.timer) return;
    state.timer = setInterval(simulateStep, 1000 / state.speed);
    $("runIndicator").textContent = "● RUNNING"; $("runIndicator").classList.add("running");
    $("playBtn").textContent = "▶ Running";
  }
  function pause() {
    if (state.timer) clearInterval(state.timer);
    state.timer = null;
    $("runIndicator").textContent = "● PAUSED"; $("runIndicator").classList.remove("running");
    $("playBtn").textContent = "▶ Play";
  }
  function simulateStep() { stepSimulation(); }
  function updateSummary() {
    $("summaryNodes").textContent = state.nodes.length;
    $("summaryWires").textContent = state.wires.length;
    $("summaryHigh").textContent = Object.values(state.wireValues).filter(Boolean).length;
  }
  function updateInspector() {
    const host = $("inspectorContent"), node = getNode(state.selectedId);
    host.replaceChildren();
    if (!node) {
      host.className = "inspector-empty";
      const icon = document.createElement("span"); icon.className = "empty-icon"; icon.textContent = "⌖";
      const title = document.createElement("b"); title.textContent = "Nothing selected";
      const desc = document.createElement("small"); desc.textContent = "Select a component on the board to inspect its pins and state.";
      host.append(icon, title, desc); return;
    }
    host.className = "property-list";
    const addRow = (label, value) => {
      const row = document.createElement("div"); row.className = "property-row";
      const a = document.createElement("span"), b = document.createElement("b");
      a.textContent = label; b.textContent = value; row.append(a, b); host.append(row);
    };
    addRow("COMPONENT", node.type);
    addRow("ID", node.id);
    addRow("POSITION", `${node.x}, ${node.y}`);
    addRow("OUTPUT STATE", node.value ? "HIGH (1)" : "LOW (0)");
    addRow("INPUT PINS", String(inputCounts[node.type] || 0));
    if (node.type === "TOGGLE") {
      const toggle = document.createElement("button"); toggle.className = "toggle-state"; toggle.textContent = `Switch to ${node.value ? "LOW (0)" : "HIGH (1)"}`;
      toggle.addEventListener("click", () => { node.value = node.value ? 0 : 1; updateInspector(); render(); save(); }); host.append(toggle);
    }
    const actions = document.createElement("div"); actions.className = "property-actions";
    const remove = document.createElement("button"); remove.className = "btn btn-danger btn-small"; remove.textContent = "Delete component"; remove.addEventListener("click", () => deleteNode(node.id));
    actions.append(remove); host.append(actions);
  }
  function save() {
    try {
      const data = { version: 1, nodes: state.nodes, wires: state.wires, nextId: state.nextId, tick: state.tick };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      $("saveStatus").textContent = "● SAVED LOCALLY"; $("saveStatus").classList.add("saved");
    } catch (error) { $("saveStatus").textContent = "● SAVE FAILED"; console.error("GateCraft autosave failed:", error); }
  }
  function validateCircuit(data) {
    if (!data || !Array.isArray(data.nodes) || !Array.isArray(data.wires)) throw new Error("Invalid circuit JSON: nodes and wires arrays are required.");
    const ids = new Set();
    for (const node of data.nodes) {
      if (!node || typeof node.id !== "string" || !Object.hasOwn(inputCounts, node.type) || !Number.isFinite(node.x) || !Number.isFinite(node.y)) throw new Error("Invalid node entry in circuit JSON.");
      if (ids.has(node.id)) throw new Error(`Duplicate component ID: ${node.id}`);
      ids.add(node.id);
    }
    for (const wire of data.wires) {
      if (!wire || typeof wire.id !== "string" || typeof wire.from !== "string" || typeof wire.to !== "string") throw new Error("Invalid wire entry in circuit JSON.");
      const fromId = wire.from.split(":")[0], toParts = wire.to.split(":"), toNode = ids.has(toParts[0]) ? data.nodes.find(n => n.id === toParts[0]) : null;
      const fromNode = data.nodes.find(n => n.id === fromId);
      if (!fromNode || !toNode || !wire.from.endsWith(":out:0") || toParts[1] !== "in" || Number(toParts[2]) >= (inputCounts[toNode.type] || 0)) throw new Error("Wire references a missing or invalid pin.");
    }
  }
  function importData(data) {
    validateCircuit(data);
    pause();
    state.nodes = data.nodes.map(n => ({ ...n }));
    state.wires = data.wires.map(w => ({ ...w }));
    state.wireValues = {};
    for (const wire of state.wires) state.wireValues[wire.to] = 0;
    // Recompute a monotonic numeric suffix above all imported IDs, avoiding collisions.
    const maxSuffix = [...state.nodes.map(n => n.id), ...state.wires.map(w => w.id)]
      .reduce((max, id) => Math.max(max, Number((id.match(/\d+$/) || [0])[0])), 0);
    state.nextId = Math.max(Number(data.nextId) || 1, maxSuffix + 1);
    state.tick = Number(data.tick) || 0;
    state.selectedId = null; state.pendingOutput = null;
    $("tickCount").textContent = state.tick.toLocaleString();
    render(); updateInspector(); save(); showToast("Circuit imported successfully.");
  }
  function exportJSON() {
    const data = { app: "GateCraft Lite", version: 1, nodes: state.nodes, wires: state.wires, nextId: state.nextId, tick: state.tick };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = "gatecraft-circuit.json"; a.click(); URL.revokeObjectURL(url);
  }
  function loadPreset(name) {
    pause(); state.nodes = []; state.wires = []; state.wireValues = {}; state.selectedId = null; state.pendingOutput = null; state.tick = 0; state.nextId = 1;
    const add = (type, x, y) => createNode(type, x, y);
    if (name === "half") {
      const a = add("TOGGLE", 120, 200), b = add("TOGGLE", 120, 440);
      const xor = add("XOR", 400, 200), and = add("AND", 400, 440);
      const sum = add("LED", 700, 200), carry = add("LED", 700, 440);
      state.wires = [
        { id: uid("w"), from: outputPin(a), to: pinId(xor.id, "in", 0) },
        { id: uid("w"), from: outputPin(b), to: pinId(xor.id, "in", 1) },
        { id: uid("w"), from: outputPin(a), to: pinId(and.id, "in", 0) },
        { id: uid("w"), from: outputPin(b), to: pinId(and.id, "in", 1) },
        { id: uid("w"), from: outputPin(xor), to: pinId(sum.id, "in", 0) },
        { id: uid("w"), from: outputPin(and), to: pinId(carry.id, "in", 0) }
      ];
    } else {
      // Cross-coupled NOR latch is represented with OR + NOT stages:
      // Q = NOT(S OR Qbar), Qbar = NOT(R OR Q).
      const s = add("TOGGLE", 120, 200), r = add("TOGGLE", 120, 520);
      const orQ = add("OR", 420, 200), notQ = add("NOT", 660, 200);
      const orQb = add("OR", 420, 520), notQb = add("NOT", 660, 520);
      const ledQ = add("LED", 960, 200), ledQb = add("LED", 960, 520);
      const W = (from, to) => ({ id: uid("w"), from, to });
      state.wires = [
        W(outputPin(s), pinId(orQ.id, "in", 0)),
        W(outputPin(notQb), pinId(orQ.id, "in", 1)),
        W(outputPin(r), pinId(orQb.id, "in", 0)),
        W(outputPin(notQ), pinId(orQb.id, "in", 1)),
        W(outputPin(orQ), pinId(notQ.id, "in", 0)),
        W(outputPin(orQb), pinId(notQb.id, "in", 0)),
        W(outputPin(notQ), pinId(ledQ.id, "in", 0)),
        W(outputPin(notQb), pinId(ledQb.id, "in", 0))
      ];
    }
    for (const wire of state.wires) state.wireValues[wire.to] = 0;
    state.tick = 0; $("tickCount").textContent = "0";
    render(); updateInspector(); save();
    showToast(name === "half" ? "Half Adder preset loaded. Toggle A and B, then Step." : "SR-Latch preset loaded. Set or reset the latch using the input toggles.");
    simulateStep();
  }
  function clearBoard() {
    pause(); state.nodes = []; state.wires = []; state.wireValues = {}; state.selectedId = null; state.pendingOutput = null; state.tick = 0; state.nextId = 1;
    $("tickCount").textContent = "0"; render(); updateInspector(); save();
  }
  function place(type, x = 600, y = 380) {
    const node = createNode(type, x, y);
    setSelected(node.id); render(); updateInspector(); save();
    $("boardHint").hidden = true;
    return node;
  }

  document.querySelectorAll(".component-tool").forEach(button => button.addEventListener("click", () => {
    document.querySelectorAll(".component-tool").forEach(b => b.classList.remove("active"));
    button.classList.add("active");
    const type = button.dataset.type;
    place(type, 600, 380);
    showToast(`${type} placed. Drag it to position.`);
  }));
  board.addEventListener("click", event => {
    if (event.target.closest(".node") || event.target.closest(".wire")) return;
    if (state.pendingOutput) { state.pendingOutput = null; renderWires(); $("wireStatus").textContent = "No connection selected"; }
  });
  $("playBtn").addEventListener("click", play);
  $("pauseBtn").addEventListener("click", pause);
  $("stepBtn").addEventListener("click", simulateStep);
  $("speedRange").addEventListener("input", event => {
    state.speed = Number(event.target.value); $("speedValue").textContent = `${state.speed} ticks/s`;
    if (state.timer) { pause(); play(); }
  });
  $("exportBtn").addEventListener("click", exportJSON);
  $("importBtn").addEventListener("click", () => $("importFile").click());
  $("importFile").addEventListener("change", async event => {
    const file = event.target.files[0]; if (!file) return;
    try { importData(JSON.parse(await file.text())); }
    catch (error) { showToast(error.message || "Could not import circuit."); }
    event.target.value = "";
  });
  $("halfAdderBtn").addEventListener("click", () => loadPreset("half"));
  $("srLatchBtn").addEventListener("click", () => loadPreset("latch"));
  $("newBoardBtn").addEventListener("click", () => { clearBoard(); showToast("New empty board created."); });
  $("clearBoardBtn").addEventListener("click", () => { clearBoard(); showToast("Board cleared."); });
  $("clearWiresBtn").addEventListener("click", () => {
    state.wires = []; state.wireValues = {}; state.pendingOutput = null;
    render(); save(); showToast("All wires cleared.");
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Delete" || event.key === "Backspace") {
      if (["INPUT", "TEXTAREA"].includes(document.activeElement.tagName)) return;
      if (state.selectedId) deleteNode(state.selectedId);
    }
    if (event.key === "Escape") { state.pendingOutput = null; renderWires(); $("wireStatus").textContent = "No connection selected"; }
  });
  window.addEventListener("beforeunload", pause);

  // Restore last autosaved board. Invalid or stale storage is ignored safely.
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) importData(JSON.parse(stored));
    else { render(); updateInspector(); }
  } catch (error) { console.warn("Could not restore saved GateCraft board:", error); render(); updateInspector(); }
})();