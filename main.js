import * as pc from './engine.mjs';

const canvas = document.getElementById('c');
const app = new pc.Application(canvas, {
  mouse: new pc.Mouse(canvas), touch: new pc.TouchDevice(canvas), keyboard: new pc.Keyboard(window),
  graphicsDeviceOptions: { antialias: true, alpha: false }
});
app.setCanvasFillMode(pc.FILLMODE_FILL_WINDOW);
app.setCanvasResolution(pc.RESOLUTION_AUTO);
app.graphicsDevice.maxPixelRatio = Math.min(window.devicePixelRatio || 1, 2);
window.addEventListener('resize', () => app.resizeCanvas());
app.start();

const P = new URLSearchParams(location.search);
const NAVY = '#0b1650', GOLD = '#c9a03e', BLUE = '#2b6bff';
const col = (h) => { const c = new pc.Color(); c.fromString(h); return c; };
const mat = (h, o = {}) => { const m = new pc.StandardMaterial(); m.diffuse = col(h); m.gloss = o.gloss ?? 0.3; m.metalness = o.metal ?? 0; m.useMetalness = true;
  if (o.emissive) { m.emissive = col(o.emissive); m.emissiveIntensity = o.ei ?? 1; } m.update(); return m; };
const add = (parent, type, m, pos, scale, rot) => {
  const e = new pc.Entity(); e.addComponent('render', { type, material: m, castShadows: type !== 'plane', receiveShadows: true });
  if (pos) e.setLocalPosition(...pos); if (scale) e.setLocalScale(...scale); if (rot) e.setLocalEulerAngles(...rot);
  parent.addChild(e); return e;
};
const root = new pc.Entity('world'); app.root.addChild(root);

// ---------- scene look: night match ----------
app.scene.ambientLight = col('#6a7ac0');
app.scene.fog.type = pc.FOG_LINEAR; app.scene.fog.color = col('#0a1030'); app.scene.fog.start = 70; app.scene.fog.end = 260;
const sun = new pc.Entity('floodlight'); sun.addComponent('light', { type: 'directional', color: col('#fff3d6'), intensity: 1.35, castShadows: true,
  shadowResolution: 2048, shadowDistance: 60, shadowBias: 0.2, normalOffsetBias: 0.05 });
sun.setEulerAngles(55, 35, 0); app.root.addChild(sun);

const cam = new pc.Entity('cam'); cam.addComponent('camera', { clearColor: col('#050a24'), fov: 52, nearClip: 0.3, farClip: 400 });
app.root.addChild(cam);


// ---------- assets ----------
const loadC = (name, url) => new Promise((res, rej) => { const a = new pc.Asset(name, 'container', { url }); a.on('load', () => res(a.resource)); a.on('error', rej); app.assets.add(a); app.assets.load(a); });
const [stadC, goalC, playC] = await Promise.all([loadC('stad', 'assets/stadium.glb'), loadC('goal', 'assets/goal.glb'), loadC('pl', 'assets/player.glb')]);
const PL = 52.5, PW = 34;
function crowdTex() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128; const g = c.getContext('2d'); g.fillStyle = '#1a2150'; g.fillRect(0, 0, 512, 128);
  const pal = ['#0b1650', '#c9a03e', '#2b6bff', '#f2f2f2', '#c0392b', '#2c3a8c'];
  for (let y = 0; y < 128; y += 6) for (let x = 0; x < 512; x += 5) { g.fillStyle = pal[Math.random() * pal.length | 0]; g.fillRect(x + 1, y + 1, 3, 4); g.fillStyle = '#e8c9a0'; g.fillRect(x + 1, y - 1, 3, 2); }
  return c;
}
const ct = new pc.Texture(app.graphicsDevice, { width: 512, height: 128, format: pc.PIXELFORMAT_RGBA8, mipmaps: true, addressU: pc.ADDRESS_REPEAT, addressV: pc.ADDRESS_REPEAT });
ct.setSource(crowdTex());
// stadium (CC0, Innerscene). Pitch mesh is measured and fitted to 105 x 68 m, long axis = world Z.
const stad = stadC.instantiateRenderEntity(); root.addChild(stad);
const pitchNode = stad.findByName('Pitch');
let pb = null; pitchNode.findComponents('render').forEach(r => r.meshInstances.forEach(mi => { if (!pb) pb = mi.aabb.clone(); else pb.add(mi.aabb); }));
const sx = pb.halfExtents.x * 2, sz = pb.halfExtents.z * 2;
const long = Math.max(sx, sz), rot = sx > sz ? 90 : 0, k = 105 / long;
stad.setLocalEulerAngles(0, rot, 0); stad.setLocalScale(k, k, k);
stad.setPosition(0, 0, 0);
{ let b2 = null; pitchNode.findComponents('render').forEach(r => r.meshInstances.forEach(mi => { if (!b2) b2 = mi.aabb.clone(); else b2.add(mi.aabb); }));
  const c = b2.center; stad.setPosition(-c.x, 0, -c.z); }
window.__pitchInfo = { sx, sz, k, rot };
stad.findComponents('render').forEach(r => r.meshInstances.forEach(mi => {
  const m = mi.material; if (!m) return;
  if (m.name === 'Blue stadium seat rows') { const nm = m.clone(); nm.diffuseMap = ct; nm.emissiveMap = ct; nm.emissive = col('#777777'); nm.diffuseMapTiling.set(14, 3); nm.emissiveMapTiling.set(14, 3); nm.update(); mi.material = nm; }
  if (m.name === 'Grass pitch with markings') { if (m.diffuseMap) m.diffuseMap.anisotropy = 8; }
}));
const goalA = goalC.instantiateRenderEntity(); root.addChild(goalA); goalA.setPosition(0, 0, PL); goalA.setEulerAngles(0, 180, 0);
const goalB = goalC.instantiateRenderEntity(); root.addChild(goalB); goalB.setPosition(0, 0, -PL);

// ---------- players: real rigged model (CC-BY LasquetiSpice) + Quaternius CC0 clips ----------
const STATES = ['Idle', 'Walk', 'Jog', 'Sprint', 'Kick', 'Victory'];
function makePlayer(tint) {
  const p = new pc.Entity('player'); root.addChild(p);
  const h = new pc.Entity(); p.addChild(h); h.setLocalEulerAngles(0, 180, 0); const m = playC.instantiateRenderEntity(); h.addChild(m); m.setLocalEulerAngles(-90, 0, 0); m.setLocalPosition(0, 1.04, 0); p.model = m; p.holder = h;
  m.findComponents('render').forEach(r => r.meshInstances.forEach(mi => { mi.cull = false;
    if (tint && mi.material && mi.material.name === 'Ch38_body') { const nm = mi.material.clone(); nm.diffuse = col(tint); nm.update(); mi.material = nm; } }));
  if (!P.has('noanim')) { h.addComponent('anim', { activate: true });
  h.anim.loadStateGraph(new pc.AnimStateGraph({ layers: [{ name: 'base', states: [{ name: 'START' }, ...STATES.map(n => ({ name: n, speed: 1, loop: n !== 'Kick' && n !== 'Victory' || n === 'Victory' }))], transitions: [{ from: 'START', to: 'Idle', time: 0 }] }], parameters: {} }));
  const ORDER = ['Idle', 'Walk', 'Jog', 'Sprint', 'Kick', 'Pass', 'Victory', 'Slide', 'Run'];
  playC.animations.forEach((a, i) => { if (STATES.includes(ORDER[i])) h.anim.baseLayer.assignAnimation(ORDER[i], a.resource, 1, ORDER[i] !== 'Kick'); }); }
  p.anim = h.anim || { baseLayer: null }; p.cur = 'Idle'; p.v = new pc.Vec3(); p.heading = 0; p.kickT = 0;
  return p;
}
function animate(p, dt) {
  if (!p.anim.baseLayer) return; const sp = p.v.length(); let s = sp < .4 ? 'Idle' : sp < 3 ? 'Walk' : sp < 6.5 ? 'Jog' : 'Sprint';
  if (p.kickT > 0) { p.kickT -= dt; s = 'Kick'; } if (p.celeb) s = 'Victory';
  if (P.has('force') && p === me) s = P.get('force');
  if (s !== p.cur) { p.cur = s; p.anim.baseLayer.transition(s, .2); }
  p.anim.speed = (s === 'Walk' || s === 'Jog' || s === 'Sprint') ? Math.max(.7, Math.min(sp / ({ Walk: 1.6, Jog: 4.5, Sprint: 8 }[s]), 1.4)) : 1;
}
const ball = new pc.Entity('ball'); root.addChild(ball);
const ballMesh = add(ball, 'sphere', mat('#ffffff', { gloss: .7 }), [0, 0, 0], [.5, .5, .5]);
add(ball, 'sphere', mat('#111111'), [0, .09, -.15], [.2, .2, .2]); add(ball, 'sphere', mat('#111111'), [.15, -.05, .13], [.2, .2, .2]);
ball.vel = new pc.Vec3();

const team = [], opp = [];
const home = [[0, -6], [-14, 6], [14, 6], [-8, -22]], away = [[0, 12], [-12, 24], [12, 24], [0, 40]];
home.forEach(([x, z], i) => { const p = makePlayer(null); p.home = [x, z]; p.setPosition(x, 0, z); team.push(p); });
away.forEach(([x, z], i) => { const p = makePlayer('#ff9a9a'); p.home = [x, z]; p.setPosition(x, 0, z); p.setEulerAngles(0, 180, 0); p.heading = Math.PI; opp.push(p); });
const me = team[0]; window.__me = me; window.__pc = playC; let fit = 0; [...team, ...opp].forEach(p => p.holder.setLocalScale(.81, .81, .81));
let score = [0, 0], freeze = 0;
const msgEl = document.getElementById('msg'), scoreEl = document.getElementById('score');
function resetKick() { ball.setPosition(0, .22, 0); ball.vel.set(0, 0, 0); [...team, ...opp].forEach(p => { p.setPosition(p.home[0], 0, p.home[1]); p.v.set(0, 0, 0); });
  me.setPosition(0, 0, -3); me.heading = 0; }
resetKick();

// ---------- input ----------
const keys = {}; addEventListener('keydown', e => { keys[e.code] = 1; if (e.code === 'Space') wantShoot = 1; }); addEventListener('keyup', e => keys[e.code] = 0);
let stickV = [0, 0], wantShoot = 0, wantPass = 0;
const stick = document.getElementById('stick'), knob = document.getElementById('knob'); let sid = null;
const sMove = (t) => { const r = stick.getBoundingClientRect(), cx = r.left + 65, cy = r.top + 65; let dx = t.clientX - cx, dy = t.clientY - cy; const l = Math.hypot(dx, dy), m = 55; if (l > m) { dx *= m / l; dy *= m / l; }
  knob.style.left = 40 + dx + 'px'; knob.style.top = 40 + dy + 'px'; stickV = [dx / m, dy / m]; };
stick.addEventListener('touchstart', e => { e.preventDefault(); sid = e.changedTouches[0].identifier; sMove(e.changedTouches[0]); }, { passive: false });
stick.addEventListener('touchmove', e => { e.preventDefault(); for (const t of e.changedTouches) if (t.identifier === sid) sMove(t); }, { passive: false });
const sEnd = () => { sid = null; stickV = [0, 0]; knob.style.left = '40px'; knob.style.top = '40px'; };
stick.addEventListener('touchend', sEnd); stick.addEventListener('touchcancel', sEnd);
const bind = (id, f) => { const el = document.getElementById(id); el.addEventListener('touchstart', e => { e.preventDefault(); f(); }, { passive: false }); el.addEventListener('mousedown', f); };
bind('shoot', () => wantShoot = 1); bind('pass', () => wantPass = 1);

// ---------- game loop ----------
const tmp = new pc.Vec3();
function kick(p, power, lift, aim) {
  p.kickT = .5;
  const dx = Math.sin(aim), dz = Math.cos(aim);
  ball.vel.set(dx * power, lift, dz * power);
}
function think(p, dt, tx, tz, speed) {
  const pos = p.getPosition(); let dx = tx - pos.x, dz = tz - pos.z; const d = Math.hypot(dx, dz);
  if (d > .3) { dx /= d; dz /= d; p.v.set(dx * speed, 0, dz * speed); } else p.v.set(0, 0, 0);
}
let camPos = new pc.Vec3(0, 9, -17);
app.on('update', (dt) => {
  dt = Math.min(dt, 1 / 20); fit++; window.__fit = fit;
  if (freeze > 0) { freeze -= dt; if (freeze <= 0) { msgEl.style.opacity = 0; resetKick(); } }
  const demo = P.has('demo');
  // player control
  let ix = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0) + stickV[0] * -1 * -1;
  let iz = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0) - stickV[1];
  ix = -ix;  // camera looks +z, so screen-right is world -x
  if (demo) { const bp = ball.getPosition(), mp = me.getPosition(); ix = bp.x - mp.x; iz = bp.z - mp.z - 1.2; if (mp.z > 30) wantShoot = 1; }
  const il = Math.hypot(ix, iz);
  if (freeze <= 0) {
    if (il > .1) { const n = Math.min(il, 1); me.v.set(ix / il * 7.5 * n, 0, iz / il * 7.5 * n); me.heading = Math.atan2(me.v.x, me.v.z); } else me.v.set(0, 0, 0);
    const bp = ball.getPosition(), mp = me.getPosition(); const near = Math.hypot(bp.x - mp.x, bp.z - mp.z) < 1.3;
    if (near && wantShoot) { const toG = Math.atan2(-mp.x, PL - mp.z); kick(me, 24, 3, toG * .6 + me.heading * .4); }
    else if (near && wantPass) { const mate = team[1 + (Math.random() * 3 | 0)].getPosition(); kick(me, 15, .3, Math.atan2(mate.x - mp.x, mate.z - mp.z)); }
    else if (near && me.v.length() > 1) { ball.vel.x = me.v.x * 1.15 + ball.vel.x * .2; ball.vel.z = me.v.z * 1.15 + ball.vel.z * .2; }
    wantShoot = 0; wantPass = 0;
    // teammates + opponents
    const bp2 = ball.getPosition();
    [...team.slice(1), ...opp].forEach((p, i) => {
      const own = team.includes(p), pos = p.getPosition(), d = Math.hypot(bp2.x - pos.x, bp2.z - pos.z);
      const chase = d < 14 || (!own && i % 2 === 0 && d < 22);
      if (chase) { think(p, dt, bp2.x, bp2.z, own ? 5.6 : 5.2); } else think(p, dt, p.home[0] + bp2.x * .25, p.home[1] + bp2.z * .35, 3.2);
      if (d < 1.2) { const goalZ = own ? PL : -PL; kick(p, 13 + Math.random() * 5, .8, Math.atan2(-pos.x, goalZ - pos.z)); }
    });
  } else [...team, ...opp].forEach(p => p.v.set(0, 0, 0));
  [...team, ...opp].forEach(p => {
    const pos = p.getPosition(); p.setPosition(pos.x + p.v.x * dt, 0, pos.z + p.v.z * dt);
    if (p.v.lengthSq() > .5) p.heading = Math.atan2(p.v.x, p.v.z);
    p.setEulerAngles(0, p.heading * 180 / Math.PI + (window.__yoff || 0), 0); animate(p, dt);
  });
  // ball physics: gravity, rolling friction, ground bounce
  const bp = ball.getPosition(); let vy = ball.vel.y - 9.8 * dt, y = bp.y + vy * dt;
  if (y < .22) { y = .22; vy = Math.abs(vy) > 1.5 ? -vy * .55 : 0; }
  ball.vel.y = vy; const fr = y <= .23 ? Math.pow(.45, dt) : Math.pow(.9, dt); ball.vel.x *= fr; ball.vel.z *= fr;
  let nx = bp.x + ball.vel.x * dt, nz = bp.z + ball.vel.z * dt;
  const spd = Math.hypot(ball.vel.x, ball.vel.z); ballMesh.rotateLocal(ball.vel.z * dt * 130, 0, -ball.vel.x * dt * 130);
  // goals / bounds
  if (freeze <= 0 && Math.abs(nz) > PL && Math.abs(nx) < 3.66 && y < 2.44) {
    const mine = nz > 0; score[mine ? 0 : 1]++; scoreEl.textContent = `EL6 ${score[0]} : ${score[1]} RIVAL`;
    msgEl.textContent = mine ? 'GOAL!' : 'RIVAL GOAL'; msgEl.style.opacity = 1; freeze = 2.6;
  }
  if (Math.abs(nx) > PW + 1) { nx = Math.sign(nx) * (PW + 1); ball.vel.x *= -.4; }
  if (Math.abs(nz) > PL + 2.2) { nz = Math.sign(nz) * (PL + 2.2); ball.vel.z *= -.2; }
  else if (Math.abs(nz) > PL && Math.abs(nx) >= 3.66 && Math.abs(bp.z) <= PL) { nz = Math.sign(nz) * PL; ball.vel.z *= -.4; }
  ball.setPosition(nx, y, nz);
  // camera: broadcast-style chase
  const mp = me.getPosition(), tgt = new pc.Vec3(mp.x * .7 + nx * .3, 0, mp.z * .6 + nz * .4);
  const want = new pc.Vec3(tgt.x * .9, 10.5, tgt.z - 16); camPos.lerp(camPos, want, 1 - Math.pow(.02, dt));
  cam.setPosition(camPos); cam.lookAt(tgt.x, 1, tgt.z + 6);
  if (P.has('close')) { cam.setPosition(nx + 2, 2.2, nz - 4); cam.lookAt(nx, .5, nz); }
  if (P.has('freeze') && me.anim.baseLayer) { me.anim.baseLayer.activeStateCurrentTime = +P.get('freeze'); me.anim.speed = 0; }
  if (P.has('me')) { cam.setPosition(mp.x - 1.5, 1.3, mp.z + 4.5); cam.lookAt(mp.x, 1.0, mp.z); }
  window.__dbg = { ball: [nx, y, nz], me: [mp.x, mp.z], score };
});
window.__ready = true;
