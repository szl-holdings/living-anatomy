/* szl-holo3d v1 — full 3D holographic layer for SZL Spaces (2026-11-15).
   Leader patterns leveraged from the 2026-11-15 web sweep:
   - spatial-hud (instanced particles, Fibonacci sphere, custom GLSL, glass HUD)
   - HOLO.SYS holographic shader visualizer (scanlines + fresnel rim + additive)
   - Three.js r182 WebGL2 baseline (WebGPU-forward leader stack)
   - Brain-Storm honesty doctrine (measured vs rendered, labelled)
   Fail-closed: no WebGL -> canvas hidden, page fully usable; API errors -> OFFLINE. */
import * as THREE from 'three';

const CFG = window.SZL_HOLO3D || { mode: 'brain' };
const REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const canvas = document.getElementById('szl-holo3d');
const hud = document.getElementById('szl-holo3d-hud');
const tip = document.getElementById('szl-holo3d-tip');

let renderer = null;
try {
  renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
} catch (e) {
  if (canvas) canvas.style.display = 'none';
  if (hud) hud.insertAdjacentHTML('beforeend', '<span class="chip off">3D OFF — WebGL unavailable, failing closed</span>');
}

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 200);
camera.position.set(0, 1.2, 16);
const group = new THREE.Group();
scene.add(group);

const TEAL = new THREE.Color(0x3af4c8), GOLD = new THREE.Color(0xe8c074);

function fib(i, n, r) {
  const phi = Math.acos(1 - 2 * (i + 0.5) / n);
  const th = Math.PI * (1 + Math.sqrt(5)) * (i + 0.5);
  return new THREE.Vector3(r * Math.sin(phi) * Math.cos(th), r * Math.cos(phi) * 0.72, r * Math.sin(phi) * Math.sin(th));
}

const STATE = { nodes: [], api: {} };

function buildBrain(N) {
  const pos = new Float32Array(N * 3), seed = new Float32Array(N);
  const pts = [];
  const R = 5.2;
  for (let i = 0; i < N; i++) {
    const hemi = i % 2 === 0 ? 1 : -1;
    const p = fib(Math.floor(i / 2), Math.ceil(N / 2), R * (0.55 + 0.45 * Math.pow(Math.random(), 0.35)));
    p.x = Math.abs(p.x) * hemi * 1.08 + hemi * 0.35;
    p.y += 0.16 * Math.sin(3 * p.x);
    pts.push(p);
    pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z;
    seed[i] = Math.random();
  }
  const edges = [];
  for (let i = 0; i < pts.length; i++) {
    let best = -1, bd = 1e9;
    for (let j = 0; j < pts.length; j++) {
      if (i === j) continue;
      const d = pts[i].distanceToSquared(pts[j]);
      if (d < bd && d > 0.05) { bd = d; best = j; }
    }
    if (best >= 0 && bd < 30) edges.push([i, best]);
  }
  return { pos, seed, edges, pts };
}

function buildMesh(registry) {
  const nodes = (registry && (registry.nodes || registry.mesh || registry)) || [];
  const list = Array.isArray(nodes) ? nodes : [];
  if (!list.length) return buildBrain(1800);
  const per = 60;
  const N = list.length * per;
  const pos = new Float32Array(N * 3), seed = new Float32Array(N);
  const pts = [];
  list.forEach((nd, k) => {
    const c = fib(k, list.length, 5.4);
    STATE.nodes.push({ id: nd.id || nd.name || ('node-' + k), role: nd.role || nd.state || '', c });
    for (let j = 0; j < per; j++) {
      const i = k * per + j;
      const q = c.clone().add(fib(j, per, 1.15 + 0.5 * Math.pow(Math.random(), 0.5)));
      pts.push(q);
      pos[i * 3] = q.x; pos[i * 3 + 1] = q.y; pos[i * 3 + 2] = q.z;
      seed[i] = Math.random();
    }
  });
  const edges = [];
  for (let i = 0; i < list.length - 1; i++) edges.push([i * per, (i + 1) * per]);
  return { pos, seed, edges, pts };
}

let geo = null;
function mount(data) {
  geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(data.pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(data.seed, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uCyan: { value: TEAL }, uGold: { value: GOLD }, uSize: { value: innerWidth < 640 ? 2.6 : 3.4 } },
    vertexShader: 'attribute float aSeed; uniform float uTime; uniform float uSize; varying float vSeed; varying vec3 vPos;' +
      'void main(){ vSeed=aSeed; vPos=position; vec4 mv=modelViewMatrix*vec4(position,1.0);' +
      'float w=0.75+0.25*sin(uTime*2.0+aSeed*6.2831); gl_PointSize=uSize*w*(120.0/max(0.001,-mv.z)); gl_Position=projectionMatrix*mv; }',
    fragmentShader: 'uniform float uTime; uniform vec3 uCyan; uniform vec3 uGold; varying float vSeed; varying vec3 vPos;' +
      'void main(){ vec2 c=gl_PointCoord-0.5; float d=length(c); float a=smoothstep(0.5,0.04,d);' +
      'float scan=0.82+0.18*sin(vPos.y*9.0-uTime*5.0);' +
      'float rim=smoothstep(0.16,0.0,abs(abs(vPos.y)-4.4));' +
      'vec3 col=mix(uCyan,uGold,clamp(vSeed*0.85+rim*0.6,0.0,1.0));' +
      'float alpha=a*scan*(0.55+0.45*sin(uTime*1.7+vSeed*12.566));' +
      'if(alpha<0.015) discard; gl_FragColor=vec4(col,alpha); }'
  });
  group.add(new THREE.Points(geo, mat));
  const lp = new Float32Array(data.edges.length * 6);
  data.edges.forEach((e, i) => {
    lp[i * 6] = data.pos[e[0] * 3]; lp[i * 6 + 1] = data.pos[e[0] * 3 + 1]; lp[i * 6 + 2] = data.pos[e[0] * 3 + 2];
    lp[i * 6 + 3] = data.pos[e[1] * 3]; lp[i * 6 + 4] = data.pos[e[1] * 3 + 1]; lp[i * 6 + 5] = data.pos[e[1] * 3 + 2];
  });
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.BufferAttribute(lp, 3));
  group.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: TEAL, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending })));
  group.add(new THREE.Mesh(new THREE.IcosahedronGeometry(6.4, 1), new THREE.MeshBasicMaterial({ color: TEAL, wireframe: true, transparent: true, opacity: 0.05 })));
}

if (renderer) {
  const go = (registry) => mount(CFG.mode === 'mesh' && registry ? buildMesh(registry) : buildBrain(innerWidth < 640 ? 1400 : 2600));
  if (CFG.mode === 'mesh' && CFG.sources) {
    const msrc = (CFG.sources.find(s => s[1] === 'mesh') || [])[0];
    if (msrc) {
      fetch(msrc).then(r => r.json()).then(j => { STATE.api.mesh = j; go(j); })
        .catch(() => { go(null); if (hud) hud.insertAdjacentHTML('beforeend', '<span class="chip off">CHAIN UNREACHABLE — failing closed, procedural render</span>'); });
    } else go(null);
  } else go(null);

  let px = 0, py = 0, tpx = 0, tpy = 0;
  const mouse = new THREE.Vector2();
  addEventListener('pointermove', e => {
    tpx = e.clientX / innerWidth - 0.5; tpy = e.clientY / innerHeight - 0.5;
    mouse.x = (e.clientX / innerWidth) * 2 - 1; mouse.y = -(e.clientY / innerHeight) * 2 + 1;
  }, { passive: true });
  const ray = new THREE.Raycaster();

  let dpr = Math.min(devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  function size() { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
  size(); addEventListener('resize', size);

  let t = 0, last = performance.now(), frames = 0, acc = 0, degraded = false;
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    t += dt; acc += dt; frames++;
    if (acc > 3) { const fps = frames / acc; if (!degraded && fps < 28) { degraded = true; renderer.setPixelRatio(1); } frames = 0; acc = 0; }
    px += (tpx - px) * 0.04; py += (tpy - py) * 0.04;
    if (!REDUCED) group.rotation.y += dt * 0.12;
    group.rotation.x = py * 0.35;
    camera.position.x = px * 2.2; camera.position.y = 1.2 - py * 1.4; camera.lookAt(0, 0, 0);
    const m = group.children[0]; if (m && m.material && m.material.uniforms) m.material.uniforms.uTime.value = t;
    if (STATE.nodes.length && tip) {
      ray.setFromCamera(mouse, camera);
      const ptsObj = group.children.find(o => o.type === 'Points');
      const hits = ptsObj ? ray.intersectObject(ptsObj) : [];
      if (hits.length) {
        let nd = null, bestD = 1e9;
        STATE.nodes.forEach(n => { const d = n.c.distanceTo(hits[0].point); if (d < bestD) { bestD = d; nd = n; } });
        if (nd && bestD < 1.6) {
          tip.textContent = nd.id + (nd.role ? ' — ' + nd.role : '');
          tip.style.left = ((mouse.x * 0.5 + 0.5) * innerWidth) + 'px';
          tip.style.top = (((-mouse.y * 0.5) + 0.5) * innerHeight) + 'px';
          tip.style.opacity = 1;
        } else tip.style.opacity = 0;
      } else tip.style.opacity = 0;
    }
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

if (hud) {
  hud.insertAdjacentHTML('beforeend', '<span class="chip">' + ((CFG.hud && CFG.hud.title) || '3D HOLOGRAPHIC') + '</span>');
  (CFG.sources || []).forEach(s => {
    fetch(s[0]).then(r => r.json()).then(j => {
      STATE.api[s[1]] = j;
      let label = s[1] + ': live';
      try {
        if (s[1] === 'status') label = 'state: ' + (j.state || j.service || 'live');
        if (s[1] === 'corpus') label = 'corpus: ' + (j.chunks || j.count || (j.manifest && j.manifest.chunks) || 'live');
        if (s[1] === 'health') label = 'health: ' + (j.ok === true ? 'ok' : (j.status || 'live'));
        if (s[1] === 'brain') label = 'brain cycle: live';
        if (s[1] === 'mesh') label = 'mesh nodes: ' + (((j.nodes || j.mesh || [])).length || 'live');
      } catch (e) {}
      hud.insertAdjacentHTML('beforeend', '<span class="chip ok">' + label + '</span>');
    }).catch(() => hud.insertAdjacentHTML('beforeend', '<span class="chip off">' + s[1] + ': UNREACHABLE — failing closed</span>'));
  });
  if (CFG.honesty) hud.insertAdjacentHTML('beforeend', '<span class="chip note">' + CFG.honesty + '</span>');
}
