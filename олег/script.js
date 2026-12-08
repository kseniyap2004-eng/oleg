// --- КОНСТАНТЫ ---
const R = 1.0;
const MU = 1.0;
const KM_PER_UNIT = 6371;
const ATMOSPHERE_HEIGHT = 0.02;
const DT = 0.002;
const FUEL_MAX = 100;
const FUEL_PER_DV = 500;

const SCENARIOS = [
  { id: 1, name: 'Сценарий 1: Низкая орбита', desc: 'Аппарат слишком низко. Поднимите орбиту.', r0: R + 0.06, vScale: 1.0, target: { ra: R + 0.30, rp: R + 0.22, tol: 0.04 }, fuel: FUEL_MAX },
  { id: 2, name: 'Сценарий 2: Эллиптическая', desc: 'Вытянутая орбита. Скорректируйте форму.', r0: R + 0.10, vScale: 1.18, target: { ra: R + 0.35, rp: R + 0.18, tol: 0.05 }, fuel: FUEL_MAX },
  { id: 3, name: 'Сценарий 3: Почти падение', desc: 'Почти в атмосфере. Срочно поднимите перигей.', r0: R + 0.035, vScale: 1.02, target: { ra: R + 0.26, rp: R + 0.20, tol: 0.04 }, fuel: FUEL_MAX * 0.75 }
];

// --- THREE.JS ---
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x05070d);
const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.01, 300);
camera.position.set(0, 1.6, 4.2);

const controls = new THREE.OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.minDistance = 1.4;
controls.maxDistance = 24;
controls.enablePan = false;

scene.add(new THREE.AmbientLight(0x445566, 1.2));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(5, 3, 4);
scene.add(sun);

// Звезды
(function addStars() {
  const N = 1000, pos = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const r = 70 + Math.random() * 40, t = Math.random() * Math.PI * 2, p = Math.acos(2 * Math.random() - 1);
    pos[i*3] = r*Math.sin(p)*Math.cos(t); pos[i*3+1] = r*Math.cos(p); pos[i*3+2] = r*Math.sin(p)*Math.sin(t);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0xaac4ff, size: 0.25 })));
})();

// Земля и атмосфера
const earth = new THREE.Mesh(new THREE.SphereGeometry(R, 64, 48), new THREE.MeshStandardMaterial({ color: 0x2b6cb0, roughness: 0.9 }));
scene.add(earth);
const atmosphere = new THREE.Mesh(new THREE.SphereGeometry(R * 1.02, 64, 48), new THREE.MeshBasicMaterial({ color: 0x4da3ff, transparent: true, opacity: 0.12, side: THREE.BackSide }));
scene.add(atmosphere);

// Корабль
const craft = new THREE.Group();
craft.add(new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.08), new THREE.MeshStandardMaterial({ color: 0xdddddd })));
const pL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.01, 0.06), new THREE.MeshStandardMaterial({ color: 0x2e6fd6 }));
pL.position.x = -0.09; craft.add(pL);
const pR = pL.clone(); pR.position.x = 0.09; craft.add(pR);
scene.add(craft);

// Линии орбит
const ORBIT_POINTS = 220;
const orbitGeo = new THREE.BufferGeometry();
orbitGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ORBIT_POINTS * 3), 3));
const orbitLine = new THREE.Line(orbitGeo, new THREE.LineBasicMaterial({ color: 0x4da3ff }));
scene.add(orbitLine);

const targetGeo = new THREE.BufferGeometry();
targetGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ORBIT_POINTS * 3), 3));
const targetLine = new THREE.Line(targetGeo, new THREE.LineBasicMaterial({ color: 0x39d98a }));
scene.add(targetLine);

// --- СОСТОЯНИЕ ---
const state = {
  r: new THREE.Vector3(), v: new THREE.Vector3(), fuel: FUEL_MAX, dvTotal: 0,
  paused: true, timeScale: 1, scenario: null, phase: 'menu', holdTimer: 0
};

// --- ФИЗИКА ---
function accel(r) { const d2 = r.lengthSq(); const k = -MU / (d2 * Math.sqrt(d2)); return new THREE.Vector3(r.x * k, r.y * k, r.z * k); }
function integrateStep(r, v, dt) { const a1 = accel(r); v.addScaledVector(a1, dt * 0.5); r.addScaledVector(v, dt); const a2 = accel(r); v.addScaledVector(a2, dt * 0.5); }

function getOrbitElements(r, v) {
  const rLen = r.length();
  const eps = v.lengthSq() / 2 - MU / rLen;
  const h = new THREE.Vector3().crossVectors(r, v).length();
  if (Math.abs(eps) < 1e-12) return null;
  const a = -MU / (2 * eps);
  const eSq = 1 + (2 * eps * h * h) / (MU * MU);
  const e = eSq > 0 ? Math.sqrt(eSq) : 0;
  if (e >= 1 || a <= 0) return { height_p: -1, height_a: Infinity };
  return { height_p: a * (1 - e) - R, height_a: a * (1 + e) - R };
}

// --- ИГРОВАЯ ЛОГИКА ---
function loadScenario(sc, autoStart = true) {
  state.scenario = sc;
  state.r.set(sc.r0, 0, 0);
  state.v.set(0, 0, Math.sqrt(MU / sc.r0) * sc.vScale);
  state.fuel = sc.fuel; state.dvTotal = 0; state.paused = !autoStart;
  state.phase = autoStart ? 'play' : 'menu'; state.holdTimer = 0;

  const { ra, rp } = sc.target;
  const a = (ra + rp) / 2, c = (ra - rp) / 2, b = Math.sqrt(Math.max(a*a - c*c, 0));
  const arr = targetGeo.attributes.position.array;
  for (let i = 0; i < ORBIT_POINTS; i++) {
    const t = (i / ORBIT_POINTS) * Math.PI * 2;
    arr[i*3] = a * Math.cos(t) - c; arr[i*3+1] = 0; arr[i*3+2] = b * Math.sin(t);
  }
  targetGeo.attributes.position.needsUpdate = true;
  targetLine.visible = true;

  document.getElementById('hud-scenario').textContent = sc.name;
  document.getElementById('hud-target').textContent = `Цель: A ${fmtKm(sc.target.ra - R)} / P ${fmtKm(sc.target.rp - R)} (±${Math.round(sc.target.tol * KM_PER_UNIT)} км)`;
  
  document.getElementById('btn-pause').textContent = state.paused ? 'Продолжить' : 'Пауза';
  document.getElementById('btn-time').textContent = '×1';
  
  setStatus(autoStart ? 'Миссия началась!' : 'Выберите сценарий.', autoStart ? 'warn' : '');
  updateHUD(); updateOrbitLine(); craft.position.copy(state.r); craft.lookAt(0,0,0);
}

function updateOrbitLine() {
  const r = state.r.clone(), v = state.v.clone();
  const el = getOrbitElements(r, v);
  let totalTime = 2 * Math.PI * Math.sqrt(Math.pow(R + 0.15, 3) / MU);
  if (el && isFinite(el.height_a)) totalTime = 2 * Math.PI * Math.sqrt(Math.pow((el.height_a + el.height_p + 2*R)/2, 3) / MU);
  const dtProg = totalTime / ORBIT_POINTS;
  const arr = orbitGeo.attributes.position.array;
  for (let i = 0; i < ORBIT_POINTS; i++) {
    arr[i*3] = r.x; arr[i*3+1] = r.y; arr[i*3+2] = r.z;
    integrateStep(r, v, dtProg);
  }
  orbitGeo.attributes.position.needsUpdate = true;
}

function applyImpulse(sign) {
  if (state.phase !== 'play' || state.paused) return;
  const dv = parseFloat(document.getElementById('dv').value);
  const cost = dv * FUEL_PER_DV;
  if (state.fuel < cost) { setStatus('Мало топлива!', 'bad'); return; }
  state.v.addScaledVector(state.v.clone().normalize(), sign * dv);
  state.fuel -= cost; state.dvTotal += dv;
  setStatus('Импульс выполнен', 'good');
  updateHUD(); updateOrbitLine();
}

function fmtKm(u) { return (!isFinite(u) || u < 0) ? '∞' : Math.round(u * KM_PER_UNIT).toLocaleString('ru-RU') + ' км'; }

function updateHUD() {
  const rLen = state.r.length();
  const el = getOrbitElements(state.r, state.v);
  document.getElementById('t-h').textContent = fmtKm(rLen - R);
  document.getElementById('t-v').textContent = state.v.length().toFixed(3) + ' ед.';
  document.getElementById('t-ra').textContent = el ? fmtKm(el.height_a) : '∞';
  document.getElementById('t-rp').textContent = el ? fmtKm(el.height_p) : '∞';
  document.getElementById('t-fuel').textContent = Math.max(0, state.fuel).toFixed(1);
  document.getElementById('t-dv').textContent = state.dvTotal.toFixed(3);
}

function setStatus(txt, cls = '') {
  const el = document.getElementById('t-status');
  el.textContent = txt; el.className = 'status ' + cls;
}

function checkHazards() {
  if (state.r.length() <= R + ATMOSPHERE_HEIGHT) { endGame(false, 'Сгорел в атмосфере'); return; }
  const el = getOrbitElements(state.r, state.v);
  if (!el) return;
  if (el.height_p < ATMOSPHERE_HEIGHT) setStatus('ОПАСНО: перигей ниже атмосферы!', 'warn');
  
  const t = state.scenario.target;
  const inWindow = Math.abs(el.height_a - (t.ra - R)) <= t.tol && Math.abs(el.height_p - (t.rp - R)) <= t.tol;
  if (inWindow) {
    state.holdTimer += DT;
    if (state.holdTimer * 100 >= 3) { endGame(true, 'Орбита восстановлена'); return; }
    setStatus(`Удерживайте цель: ${(state.holdTimer * 100).toFixed(1)}/3 с`, 'good');
  } else {
    state.holdTimer = 0;
  }
}

function endGame(win, reason) {
  state.phase = win ? 'win' : 'lose'; state.paused = true;
  const el = getOrbitElements(state.r, state.v);
  let score = 0, acc = 0;
  if (win && el) {
    const t = state.scenario.target;
    const err = Math.min(1, (Math.abs(el.height_a - (t.ra - R)) + Math.abs(el.height_p - (t.rp - R))) / (2 * t.tol));
    acc = Math.round((1 - err) * 100);
    score = acc * 10 + Math.round((state.fuel / state.scenario.fuel) * 50);
  }
  document.getElementById('result-title').textContent = win ? 'МИССИЯ ВЫПОЛНЕНА' : 'МИССИЯ ПРОВАЛЕНА';
  document.getElementById('result-title').style.color = win ? 'var(--ok)' : 'var(--danger)';
  document.getElementById('result-sub').textContent = reason;
  document.getElementById('r-score').textContent = win ? String(score) : '0';
  document.getElementById('r-acc').textContent = win ? acc + '%' : '—';
  document.getElementById('r-fuel').textContent = Math.max(0, state.fuel).toFixed(1);
  document.getElementById('r-dv').textContent = state.dvTotal.toFixed(3);
  showOverlay('result');
}

function showOverlay(id) {
  ['menu', 'instruction', 'result'].forEach(o => document.getElementById(o).classList.toggle('hidden', o !== id));
  document.getElementById('hud').classList.toggle('hidden', id !== null);
  document.getElementById('controls').classList.toggle('hidden', id !== null);
}

function hideAllOverlays() {
  ['menu', 'instruction', 'result'].forEach(o => document.getElementById(o).classList.add('hidden'));
  document.getElementById('hud').classList.remove('hidden');
  document.getElementById('controls').classList.remove('hidden');
}

// --- ЦИКЛ ---
let lastTime = performance.now();
function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min((now - lastTime) / 1000, 0.05); lastTime = now;
  if (state.phase === 'play' && !state.paused) {
    let rem = dt * state.timeScale;
    while (rem > 1e-9) { const step = Math.min(DT, rem); integrateStep(state.r, state.v, step); rem -= step; }
    craft.position.copy(state.r); craft.lookAt(0,0,0);
    checkHazards(); updateHUD(); updateOrbitLine();
  }
  controls.update(); renderer.render(scene, camera);
}

// --- ИНИЦИАЛИЗАЦИЯ UI ---
function boot() {
  const list = document.getElementById('scenario-list');
  list.innerHTML = '';
  let selId = 1;
  SCENARIOS.forEach(s => {
    const b = document.createElement('button');
    b.className = 'scenario-item' + (s.id === selId ? ' active' : '');
    b.innerHTML = `<b>${s.name}</b><br>${s.desc}`;
    b.onclick = () => {
      selId = s.id;
      document.querySelectorAll('.scenario-item').forEach(el => el.classList.remove('active'));
      b.classList.add('active');
    };
    list.appendChild(b);
  });

  document.getElementById('btn-start').onclick = () => { hideAllOverlays(); loadScenario(SCENARIOS.find(s=>s.id===selId) || SCENARIOS[0], true); };
  document.getElementById('btn-instruction').onclick = () => showOverlay('instruction');
  document.getElementById('btn-instr-back').onclick = () => showOverlay('menu');
  document.getElementById('btn-pro').onclick = () => applyImpulse(1);
  document.getElementById('btn-retro').onclick = () => applyImpulse(-1);
  document.getElementById('btn-pause').onclick = (e) => { state.paused = !state.paused; e.target.textContent = state.paused ? 'Продолжить' : 'Пауза'; };
  
  let tIdx = 0; const tScales = [1,2,4,8];
  document.getElementById('btn-time').onclick = (e) => { tIdx = (tIdx+1)%tScales.length; state.timeScale = tScales[tIdx]; e.target.textContent = '×'+state.timeScale; };
  
  document.getElementById('btn-menu').onclick = () => { state.phase = 'menu'; state.paused = true; showOverlay('menu'); };
  document.getElementById('btn-again').onclick = () => { hideAllOverlays(); loadScenario(state.scenario, true); };
  document.getElementById('btn-to-menu').onclick = () => { state.phase = 'menu'; state.paused = true; showOverlay('menu'); };

  document.getElementById('dv').oninput = (e) => document.getElementById('dv-val').textContent = parseFloat(e.target.value).toFixed(3);

  window.onresize = () => { camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix(); renderer.setSize(window.innerWidth, window.innerHeight); };

  showOverlay('menu');
  loadScenario(SCENARIOS[0], false);
  requestAnimationFrame(animate);
}

boot();