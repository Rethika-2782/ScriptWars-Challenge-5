const GRID = 40;
const BOARD_W = 1280;
const BOARD_H = 640;

const gates = new Map();
const pins = new Map();
let wires = new Map();
const pinToGate = new Map();
let inputWire = new Map();

let gateCounter = 1;
let wireCounter = 1;
let selectedGate = null;
let placementType = null;
let wiringFrom = null;

let playing = false;
let tickCount = 0;
let speed = 4;
let timer = null;

const board = document.getElementById('board');
const gatesLayer = document.getElementById('gates-layer');
const wiresSvg = document.getElementById('wires');

/* ---------- helpers ---------- */
function inputCount(type) {
  switch (type) { case 'AND': case 'OR': case 'XOR': return 2; case 'NOT': case 'LED': return 1; default: return 0; }
}
function outputCount(type) {
  switch (type) { case 'AND': case 'OR': case 'NOT': case 'XOR': case 'TOGGLE': case 'CLOCK': return 1; default: return 0; }
}
function evaluateGate(type, inputs) {
  switch (type) {
    case 'AND': return inputs.length && inputs.every(v => v === 1) ? 1 : 0;
    case 'OR': return inputs.some(v => v === 1) ? 1 : 0;
    case 'NOT': return inputs[0] === 1 ? 0 : 1;
    case 'XOR': return (inputs.reduce((a, b) => a ^ b, 0)) & 1;
    default: return 0;
  }
}
function newGateId() { while (gates.has('g' + gateCounter)) gateCounter++; const id = 'g' + gateCounter; gateCounter++; return id; }
function newWireId() { while (wires.has('w' + wireCounter)) wireCounter++; const id = 'w' + wireCounter; wireCounter++; return id; }

function rebuildIndexes() {
  pinToGate.clear();
  for (const [pid, p] of pins) pinToGate.set(pid, p.gateId);
  inputWire.clear();
  for (const w of wires.values()) inputWire.set(w.toPin, w.id);
}

function setStatus(msg) { document.getElementById('status').textContent = msg; }

/* ---------- placement ---------- */
function placeGate(type, gx, gy) {
  const id = newGateId();
  const g = { id, type, x: gx * GRID, y: gy * GRID, inputPins: [], outputPins: [], value: 0, toggleValue: false, clockState: false, _el: null, _switch: null, _clock: null };
  const ic = inputCount(type), oc = outputCount(type);
  for (let i = 0; i < ic; i++) { const pid = id + '_in' + i; pins.set(pid, { id: pid, gateId: id, kind: 'in', index: i }); g.inputPins.push(pid); }
  for (let i = 0; i < oc; i++) { const pid = id + '_out' + i; pins.set(pid, { id: pid, gateId: id, kind: 'out', index: i }); g.outputPins.push(pid); }
  gates.set(id, g);
  renderGate(g);
  rebuildIndexes();
  updateStats();
  autosave();
  return g;
}

function renderGate(g) {
  const el = document.createElement('div');
  el.className = 'gate';
  el.dataset.id = g.id;
  el.style.left = g.x + 'px';
  el.style.top = g.y + 'px';

  const head = document.createElement('div'); head.className = 'gate-head';
  head.innerHTML = `<span class="gate-type">${g.type}</span><span>#${g.id}</span>`;
  el.appendChild(head);

  const body = document.createElement('div'); body.className = 'gate-body';

  const inWrap = document.createElement('div');
  inWrap.style.display = 'flex'; inWrap.style.flexDirection = 'column'; inWrap.style.gap = '4px';
  for (const pid of g.inputPins) {
    const pin = document.createElement('div'); pin.className = 'pin in'; pin.dataset.pin = pid;
    pin.addEventListener('click', onPinClick);
    inWrap.appendChild(pin);
  }
  body.appendChild(inWrap);

  if (g.type === 'LED') {
    const led = document.createElement('div'); led.className = 'led'; led.dataset.led = g.id;
    body.appendChild(led);
  } else if (g.type === 'TOGGLE') {
    const sw = document.createElement('div'); sw.className = 'toggle-switch';
    sw.innerHTML = '<div class="knob"></div>';
    sw.addEventListener('click', (e) => { e.stopPropagation(); g.toggleValue = !g.toggleValue; updateVisuals(); autosave(); });
    body.appendChild(sw);
    g._switch = sw;
  } else if (g.type === 'CLOCK') {
    const ci = document.createElement('div'); ci.className = 'clock-ind';
    body.appendChild(ci);
    g._clock = ci;
  } else {
    const lbl = document.createElement('div'); lbl.textContent = g.type;
    lbl.style.fontFamily = 'var(--font-mono)'; lbl.style.fontSize = '12px'; lbl.style.color = 'var(--muted)';
    body.appendChild(lbl);
  }

  const outWrap = document.createElement('div');
  outWrap.style.display = 'flex'; outWrap.style.flexDirection = 'column'; outWrap.style.gap = '4px'; outWrap.style.marginLeft = 'auto';
  for (const pid of g.outputPins) {
    const pin = document.createElement('div'); pin.className = 'pin out'; pin.dataset.pin = pid;
    pin.addEventListener('click', onPinClick);
    outWrap.appendChild(pin);
  }
  body.appendChild(outWrap);
  el.appendChild(body);

  let dragging = false, offX = 0, offY = 0;
  el.addEventListener('pointerdown', (e) => {
    if (e.target.classList.contains('pin') || e.target.closest('.toggle-switch')) return;
    selectedGate = g.id;
    refreshSelection();
    dragging = true; el.classList.add('dragging');
    const r = el.getBoundingClientRect();
    offX = e.clientX - r.left; offY = e.clientY - r.top;
    try { el.setPointerCapture(e.pointerId); } catch (err) {}
  });
  el.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const br = board.getBoundingClientRect();
    let nx = e.clientX - br.left - offX;
    let ny = e.clientY - br.top - offY;
    nx = Math.round(nx / GRID) * GRID;
    ny = Math.round(ny / GRID) * GRID;
    nx = Math.max(0, Math.min(BOARD_W - 120, nx));
    ny = Math.max(0, Math.min(BOARD_H - 60, ny));
    g.x = nx; g.y = ny;
    el.style.left = nx + 'px'; el.style.top = ny + 'px';
    renderWires();
  });
  el.addEventListener('pointerup', () => { if (dragging) { dragging = false; el.classList.remove('dragging'); autosave(); } });
  el.addEventListener('click', (e) => {
    if (e.target.classList.contains('pin')) return;
    selectedGate = g.id; refreshSelection();
  });

  gatesLayer.appendChild(el);
  g._el = el;
}

/* ---------- wiring ---------- */
function onPinClick(e) {
  e.stopPropagation();
  const pinId = e.currentTarget.dataset.pin;
  const pin = pins.get(pinId);
  if (!pin) return;
  if (pin.kind === 'out') {
    if (wiringFrom) cancelWiring();
    wiringFrom = pinId;
    e.currentTarget.classList.add('wiring');
    setStatus('Click an input pin to connect.');
  } else {
    if (wiringFrom) {
      const fromGate = pinToGate.get(wiringFrom);
      const toGate = pinToGate.get(pinId);
      if (fromGate === toGate) { setStatus('Cannot connect a gate to itself.'); cancelWiring(); return; }
      if (inputWire.has(pinId)) deleteWire(inputWire.get(pinId), false);
      const wid = newWireId();
      wires.set(wid, { id: wid, fromPin: wiringFrom, toPin: pinId, value: 0 });
      rebuildIndexes();
      cancelWiring();
      renderWires();
      updateStats();
      autosave();
      setStatus('Wire created.');
    } else {
      if (inputWire.has(pinId)) { selectedGate = null; refreshSelection(); }
    }
  }
}

function cancelWiring() {
  if (wiringFrom) {
    document.querySelector(`[data-pin="${wiringFrom}"]`)?.classList.remove('wiring');
    wiringFrom = null;
  }
}

function deleteWire(wid, save = true) {
  const w = wires.get(wid);
  if (!w) return;
  wires.delete(wid);
  if (inputWire.get(w.toPin) === wid) inputWire.delete(w.toPin);
  rebuildIndexes();
  if (save) { renderWires(); updateStats(); autosave(); }
}

function deleteGate(id) {
  const g = gates.get(id);
  if (!g) return;
  const toDelete = [];
  for (const w of wires.values()) {
    if (g.inputPins.includes(w.toPin) || g.outputPins.includes(w.fromPin)) toDelete.push(w.id);
  }
  for (const wid of toDelete) deleteWire(wid, false);
  for (const pid of [...g.inputPins, ...g.outputPins]) pins.delete(pid);
  gates.delete(id);
  g._el?.remove();
  if (selectedGate === id) selectedGate = null;
  rebuildIndexes();
  refreshSelection();
  updateStats();
  renderWires();
  autosave();
}


function clearBoard() {
  gates.clear(); pins.clear(); wires.clear(); pinToGate.clear(); inputWire.clear();
  gateCounter = 1; wireCounter = 1; tickCount = 0; selectedGate = null;
  gatesLayer.innerHTML = ''; wiresSvg.innerHTML = '';
  document.getElementById('stat-tick').textContent = '0';
  updateStats(); autosave();
}

function serialize() {
  return {
    version: 1,
    gates: [...gates.values()].map(g => ({ id: g.id, type: g.type, x: g.x, y: g.y, toggleValue: g.toggleValue, clockState: g.clockState, value: g.value })),
    wires: [...wires.values()].map(w => ({ id: w.id, fromPin: w.fromPin, toPin: w.toPin, value: w.value })),
    counters: { gate: gateCounter, wire: wireCounter },
    tick: tickCount
  };
}

function importData(data) {
  clearBoard();
  const gList = data.gates || [];
  const wList = data.wires || [];
  for (const gd of gList) {
    const g = { id: gd.id, type: gd.type, x: gd.x, y: gd.y, inputPins: [], outputPins: [], value: gd.value || 0, toggleValue: !!gd.toggleValue, clockState: !!gd.clockState, _el: null, _switch: null, _clock: null };
    const ic = inputCount(g.type), oc = outputCount(g.type);
    for (let i = 0; i < ic; i++) { const pid = g.id + '_in' + i; pins.set(pid, { id: pid, gateId: g.id, kind: 'in', index: i }); g.inputPins.push(pid); }
    for (let i = 0; i < oc; i++) { const pid = g.id + '_out' + i; pins.set(pid, { id: pid, gateId: g.id, kind: 'out', index: i }); g.outputPins.push(pid); }
    gates.set(g.id, g);
    renderGate(g);
  }
  for (const wd of wList) wires.set(wd.id, { id: wd.id, fromPin: wd.fromPin, toPin: wd.toPin, value: wd.value || 0 });
  rebuildIndexes();
  let maxG = 0, maxW = 0;
  for (const gd of gList) { const m = String(gd.id).match(/^g(\d+)$/); if (m) maxG = Math.max(maxG, +m[1]); }
  for (const wd of wList) { const m = String(wd.id).match(/^w(\d+)$/); if (m) maxW = Math.max(maxW, +m[1]); }
  gateCounter = Math.max(gateCounter, maxG + 1);
  wireCounter = Math.max(wireCounter, maxW + 1);
  tickCount = data.tick || 0;
  document.getElementById('stat-tick').textContent = tickCount;
  updateStats();
  renderWires();
  autosave();
}

let autosaveTimer = null;
function autosave() {
  if (autosaveTimer) clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(() => {
    try {
      localStorage.setItem('gatecraft.board', JSON.stringify(serialize()));
      document.getElementById('autosave').textContent = 'auto-saved ' + new Date().toLocaleTimeString();
    } catch (e) {}
  }, 300);
}

function loadAutosave() {
  const raw = localStorage.getItem('gatecraft.board');
  if (raw) { try { importData(JSON.parse(raw)); setStatus('Restored from auto-save.'); } catch (e) {} }
}

function connectPins(fromPin, toPin) {
  const fromGate = pinToGate.get(fromPin);
  const toGate = pinToGate.get(toPin);
  if (fromGate === toGate) return;
  if (inputWire.has(toPin)) deleteWire(inputWire.get(toPin), false);
  const wid = newWireId();
  wires.set(wid, { id: wid, fromPin, toPin, value: 0 });
  rebuildIndexes();
}

function loadPresetSR() {
  clearBoard();
  const ts = placeGate('TOGGLE', 2, 3);
  const tr = placeGate('TOGGLE', 2, 9);
  const orA = placeGate('OR', 6, 2);
  const notA = placeGate('NOT', 10, 2);
  const orB = placeGate('OR', 6, 8);
  const notB = placeGate('NOT', 10, 8);
  const ledQ = placeGate('LED', 14, 2);
  const ledQb = placeGate('LED', 14, 8);
  connectPins(ts.id + '_out0', orB.id + '_in0');
  connectPins(tr.id + '_out0', orA.id + '_in0');
  connectPins(orA.id + '_out0', notA.id + '_in0');
  connectPins(orB.id + '_out0', notB.id + '_in0');
  connectPins(notA.id + '_out0', orB.id + '_in1');
  connectPins(notB.id + '_out0', orA.id + '_in1');
  connectPins(notA.id + '_out0', ledQ.id + '_in0');
  connectPins(notB.id + '_out0', ledQb.id + '_in0');
  renderWires(); updateStats(); autosave();
  setStatus('SR-Latch preset loaded. Toggle S/R inputs.');
}

function loadPresetHA() {
  clearBoard();
  const ta = placeGate('TOGGLE', 2, 3);
  const tb = placeGate('TOGGLE', 2, 9);
  const x = placeGate('XOR', 8, 3);
  const a = placeGate('AND', 8, 9);
  const ledS = placeGate('LED', 14, 3);
  const ledC = placeGate('LED', 14, 9);
  connectPins(ta.id + '_out0', x.id + '_in0');
  connectPins(tb.id + '_out0', x.id + '_in1');
  connectPins(ta.id + '_out0', a.id + '_in0');
  connectPins(tb.id + '_out0', a.id + '_in1');
  connectPins(x.id + '_out0', ledS.id + '_in0');
  connectPins(a.id + '_out0', ledC.id + '_in0');
  renderWires(); updateStats(); autosave();
  setStatus('Half Adder preset loaded.');
}

/* ---------- events ---------- */
document.querySelectorAll('.comp-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    placementType = btn.dataset.type;
    document.querySelectorAll('.comp-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    setStatus('Click on the grid to place ' + placementType + '.');
  });
});

board.addEventListener('click', (e) => {
  const isBoard = (e.target === board || e.target.id === 'gates-layer' || e.target.id === 'wires');
  if (placementType && isBoard) {
    const rect = board.getBoundingClientRect();
    const gx = Math.floor((e.clientX - rect.left) / GRID);
    const gy = Math.floor((e.clientY - rect.top) / GRID);
    placeGate(placementType, gx, gy);
    setStatus('Placed ' + placementType + '.');
    return;
  }
  if (wiringFrom && isBoard) cancelWiring();
  if (isBoard) { selectedGate = null; refreshSelection(); }
});

document.getElementById('btn-select').addEventListener('click', () => {
  placementType = null;
  document.querySelectorAll('.comp-btn').forEach(b => b.classList.remove('active'));
  setStatus('Select mode. Click a gate to select; Delete key removes.');
});
document.getElementById('btn-delete').addEventListener('click', () => {
  if (selectedGate) deleteGate(selectedGate);
  selectedGate = null; refreshSelection();
});
document.getElementById('btn-clear').addEventListener('click', () => { if (confirm('Clear board?')) clearBoard(); });

document.getElementById('btn-play').addEventListener('click', () => { playing = true; startTimer(); setStatus('Running.'); });
document.getElementById('btn-pause').addEventListener('click', () => { playing = false; stopTimer(); setStatus('Paused.'); });
document.getElementById('btn-step').addEventListener('click', () => { stepSimulation(); setStatus('Stepped one tick.'); });

document.getElementById('speed').addEventListener('input', (e) => {
  speed = +e.target.value;
  document.getElementById('speed-val').textContent = speed;
  if (playing) startTimer();
});

document.getElementById('btn-preset-sr').addEventListener('click', loadPresetSR);
document.getElementById('btn-preset-ha').addEventListener('click', loadPresetHA);

document.getElementById('btn-export').addEventListener('click', () => {
  const data = serialize();
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = 'circuit.json'; a.click();
  URL.revokeObjectURL(url);
  setStatus('Exported circuit.json');
});
document.getElementById('btn-import').addEventListener('click', () => document.getElementById('file-input').click());
document.getElementById('file-input').addEventListener('change', (e) => {
  const f = e.target.files[0]; if (!f) return;
  const r = new FileReader();
  r.onload = () => { try { importData(JSON.parse(r.result)); setStatus('Imported ' + f.name); } catch (err) { setStatus('Import failed: ' + err.message); } };
  r.readAsText(f);
  e.target.value = '';
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Delete' || e.key === 'Backspace') {
    if (selectedGate) { deleteGate(selectedGate); selectedGate = null; refreshSelection(); }
  }
  if (e.key === 'Escape') { cancelWiring(); placementType = null; document.querySelectorAll('.comp-btn').forEach(b => b.classList.remove('active')); }
});

window.addEventListener('resize', () => renderWires());

/* ---------- init ---------- */
function refreshSelection() {
  document.querySelectorAll('.gate.selected').forEach(e => e.classList.remove('selected'));
  if (selectedGate) document.querySelector(`.gate[data-id="${selectedGate}"]`)?.classList.add('selected');
}

function updateStats() {
  document.getElementById('stat-gates').textContent = gates.size;
  document.getElementById('stat-wires').textContent = wires.size;
}

updateStats();
loadAutosave();
if (gates.size === 0) setStatus('Ready. Place components or load a preset.');

function updateVisuals() {
  for (const [pid, pin] of pins) {
    const el = document.querySelector(`[data-pin="${pid}"]`);
    if (!el) continue;
    const g = gates.get(pin.gateId);
    let val = 0;
    if (pin.kind === 'out') val = g && g.value ? 1 : 0;
    else { const w = inputWire.get(pid); val = w ? (wires.get(w)?.value ? 1 : 0) : 0; }
    el.classList.toggle('high', val === 1);
  }
  for (const g of gates.values()) {
    if (g.type === 'LED') {
      const led = g._el?.querySelector('.led');
      const inPin = g.inputPins[0];
      const w = inPin ? inputWire.get(inPin) : null;
      const val = w ? (wires.get(w)?.value ? 1 : 0) : 0;
      g.value = val;
      led?.classList.toggle('high', val === 1);
    }
    if (g.type === 'TOGGLE') {
      g._switch?.classList.toggle('on', !!g.toggleValue);
      g.value = g.toggleValue ? 1 : 0;
    }
    if (g.type === 'CLOCK') {
      g._clock?.classList.toggle('high', g.value === 1);
    }
  }
}

function renderWires() {
  wiresSvg.innerHTML = '';
  for (const w of wires.values()) {
    const fromEl = document.querySelector(`[data-pin="${w.fromPin}"]`);
    const toEl = document.querySelector(`[data-pin="${w.toPin}"]`);
    if (!fromEl || !toEl) continue;
    const fromRect = fromEl.getBoundingClientRect();
    const toRect = toEl.getBoundingClientRect();
    const boardRect = board.getBoundingClientRect();
    const x1 = fromRect.left - boardRect.left + fromRect.width / 2;
    const y1 = fromRect.top - boardRect.top + fromRect.height / 2;
    const x2 = toRect.left - boardRect.left + toRect.width / 2;
    const y2 = toRect.top - boardRect.top + toRect.height / 2;
    const cx = (x1 + x2) / 2;
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', `M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`);
    path.classList.add('wire-path');
    if (w.value === 1) path.classList.add('high');
    path.dataset.wire = w.id;
    path.addEventListener('click', (e) => { e.stopPropagation(); deleteWire(w.id); });
    wiresSvg.appendChild(path);
  }
  updateVisuals();
}

function stepSimulation() {
  const next = new Map();
  for (const g of gates.values()) {
    if (g.type === 'TOGGLE') next.set(g.id, g.toggleValue ? 1 : 0);
    else if (g.type === 'CLOCK') next.set(g.id, g.clockState ? 1 : 0);
    else if (g.type === 'LED') next.set(g.id, 0);
    else {
      const ins = g.inputPins.map(pid => {
        const w = inputWire.get(pid);
        return w ? (wires.get(w)?.value ? 1 : 0) : 0;
      });
      next.set(g.id, evaluateGate(g.type, ins));
    }
  }
  for (const [id, val] of next) { const g = gates.get(id); if (g) g.value = val; }
  for (const g of gates.values()) if (g.type === 'CLOCK') g.clockState = !g.clockState;
  for (const w of wires.values()) {
    const fg = gates.get(pinToGate.get(w.fromPin));
    w.value = fg ? (fg.value ? 1 : 0) : 0;
  }
  tickCount++;
  document.getElementById('stat-tick').textContent = tickCount;
  renderWires();
  autosave();
}

function startTimer() { stopTimer(); const ms = Math.max(20, 1000 / speed); timer = setInterval(stepSimulation, ms); }
function stopTimer() { if (timer) { clearInterval(timer); timer = null; } }
