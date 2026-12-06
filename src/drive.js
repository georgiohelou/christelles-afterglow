/*
 * Afterglow "drive" model v2.
 * Extends the arcade approach of the MIT-licensed VehicleModel (stepVehicle) from
 * depixeled-chris/gta7 (Copyright 2026 Chris Sparks) with a single-track yaw/slip
 * model, gearbox, weight transfer and drift assists. The original copyright and
 * MIT license are preserved in LICENSE / ATTRIBUTION.md. Pure math, no three.js.
 *
 * INTEGRATION (main.js):
 *  1. import { stepVehicle2, DEFAULT_VEHICLE2, VEHICLE2_PRESETS, bodyMotion, cameraHints } from './drive.js';
 *  2. In `const cars = CAR_DEFS.map(...)` use `cfg: { ...DEFAULT_VEHICLE2, ...VEHICLE2_PRESETS[d.name] }`
 *     (drop the old per-car `cfg` overrides; their keys mean nothing to this model).
 *  3. In the drive loop replace `stepVehicle(prev, { throttle: fwd, steer, handbrake }, ...)` with
 *     `stepVehicle2(prev, { throttle: fwd, steer, handbrake: !!keys.Space, drift: !!(keys.ShiftLeft || keys.ShiftRight) }, activeCar.cfg, dt)`.
 *     In the collision fallback (`next = { ...prev, ... }`) also set `yawRate: 0`, and after an axis-slide do `next.yawRate *= 0.5`.
 *  4. placeCar(car): `const m = bodyMotion(car.state, car.cfg); car.mesh.rotation.order = 'YXZ';`
 *     `car.mesh.position.set(car.state.x, m.lift, car.state.z);`
 *     `car.mesh.rotation.set(-m.pitch, car.state.heading + Math.PI / 2 + m.yawOffset, m.roll);`
 *     Apply it to the OUTER group returned by makeRealCar/makeCarModel (local +z = nose, +x = left side):
 *     the inner group of realCars.normalise() carries a model-alignment yaw (-PI/2 on X-long models) and
 *     scale, so tilting the inner group would pitch/roll about the wrong axes.
 *  5. Audio: in the audio closure change `engine(speed, active)` to `engine(rpm, load, active)` with
 *     `engOsc.frequency.setTargetAtTime(38 + rpm * 160, t, 0.03); engFilter.frequency.setTargetAtTime(350 + rpm * 2600 * (0.5 + 0.5 * load), t, 0.05);`
 *     `engGain.gain.setTargetAtTime(active ? 0.04 + 0.03 * load + 0.02 * rpm : 0, t, 0.1)` and call `audio.engine(next.rpm, next.throttleLoad, true)`.
 *     Gear changes show up as quick rpm drops; next.skid (0..1) can drive a tyre-squeal noise gain.
 *  6. Camera: `const h = cameraHints(activeCar.state)`; fov = 52 + h.fovBoost; add h.shake * (random -0.5..0.5) * 0.15 to camera position;
 *     push the look target h.lookAhead metres along the velocity and lerp camYaw toward heading + h.lookYaw.
 *  7. Procedural wheels: front wheels `w.rotation.y = c.state.steerAngle || 0`.
 *
 * Units: metres, seconds, radians. state: {x,z,heading,vx,vz} (+ fields added below).
 * forward = (cos h, -sin h); left = (-sin h, -cos h); heading/yawRate increase turning left.
 */

const G = 9.81;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const approach = (cur, target, rate, dt) => {
  const d = target - cur, s = rate * dt;
  return d > s ? cur + s : d < -s ? cur - s : target;
};
const SUBSTEP = 1 / 240;

export const DEFAULT_VEHICLE2 = {
  // chassis
  mass: 1450, cgToFront: 1.25, cgToRear: 1.45, cgHeight: 0.52, inertiaScale: 1.0,
  // tyres (Pacejka-lite: F = mu*Fz*sin(C*atan(B*alpha)), B derived from stiffness)
  gripFront: 1.15, gripRear: 1.12,
  stiffnessFront: 16, stiffnessRear: 19, // cornering stiffness per unit load [1/rad]
  tireShape: 1.5,                        // >1 -> gentle falloff past the peak (drift-friendly)
  comboGrip: 0.55,                       // how much longitudinal force eats lateral grip (0..1)
  tractionLimit: 1.35,                   // drive force cap as fraction of rear mu*Fz (arcade launch grip)
  // engine / gearbox (gearTops = road speed at redline per gear, m/s; last gear's redline = top speed)
  engineAccel: 14, gearTops: [15, 25, 34.5, 42.5, 48.5, 52.8],
  idleRpm: 0.13, upshiftRpm: 0.95, downshiftRpm: 0.5, shiftTime: 0.13,
  engineBrake: 1.9, rolling: 0.18, aeroDrag: 0.00032,
  brakeDecel: 11.0, brakeBias: 0.62, reverseAccel: 5.5, reverseMaxSpeed: 12,
  // steering
  steerLow: 0.62, steerHigh: 0.2, steerSpeedRef: 13, steerRate: 5.5, steerReturn: 8,
  countersteerAssist: 0.5,
  // drift / handbrake
  driftRearGrip: 0.66, handbrakeRearGrip: 0.22, handbrakeKick: 4.5, handbrakeMaxAngle: 1.75, handbrakeDecel: 6.5, gripDrop: 10, gripRecovery: 2.6,
  driftKick: 3.6, maxDriftAngle: 0.75, driftStabilizer: 9, driftMomentum: 0.6,
  stability: 2.2,                        // non-drift yaw assist: straight-line / small-slip stability
  recoverYawDamp: 8, recoverAlign: 4,    // after a slide: kill rotation, swing velocity onto the nose
  // body motion (visual only)
  pitchGain: 0.0032, rollGain: 0.0045, pitchFreq: 1.6, rollFreq: 1.4, bodyDamping: 0.55, maxPitch: 0.05, maxRoll: 0.06,
  halfLength: 2.3, halfWidth: 0.9,       // used by bodyMotion().lift to keep the lowest corner on the road
};

export const VEHICLE2_PRESETS = {
  'MARINA GT': {}, // balanced grand tourer = default
  'SOLSTICE': {    // light, agile, tail-happy
    mass: 1250, cgToFront: 1.2, cgToRear: 1.3, inertiaScale: 0.88,
    gripFront: 1.15, gripRear: 1.04, stiffnessFront: 18, stiffnessRear: 16, tireShape: 1.6,
    engineAccel: 12.5, tractionLimit: 1.3, gearTops: [14, 23.5, 32.5, 40.5, 46.5, 50.5],
    steerLow: 0.62, steerHigh: 0.13, steerRate: 5.2, steerReturn: 9,
    driftRearGrip: 0.6, driftKick: 4.5, maxDriftAngle: 0.85, gripRecovery: 2.2, stability: 1.6,
    rollGain: 0.0052,
  },
  'NOCTURNE S': {  // fastest, grippy, planted
    mass: 1500, cgToFront: 1.3, cgToRear: 1.4, cgHeight: 0.48,
    gripFront: 1.22, gripRear: 1.22, stiffnessFront: 17, stiffnessRear: 21,
    engineAccel: 16, tractionLimit: 1.45, gearTops: [15.5, 26, 35.5, 44, 50.5, 55],
    brakeDecel: 11.8, steerHigh: 0.11, driftRearGrip: 0.7, driftKick: 3.2,
    stability: 2.8, pitchGain: 0.0028, rollGain: 0.0038,
  },
  'PEARL GT': {    // smooth, soft, comfortable
    mass: 1650, cgToFront: 1.35, cgToRear: 1.5, cgHeight: 0.56, inertiaScale: 1.08,
    gripFront: 1.08, gripRear: 1.1, stiffnessFront: 14, stiffnessRear: 18,
    engineAccel: 11, gearTops: [14.5, 24, 33, 40.5, 45.5, 49],
    brakeDecel: 10.2, steerLow: 0.55, steerRate: 3.4, steerReturn: 6,
    driftRearGrip: 0.72, driftKick: 3, stability: 3,
    pitchGain: 0.0042, rollGain: 0.006, pitchFreq: 1.2, rollFreq: 1.1, bodyDamping: 0.45,
  },
};

const torqueCurve = rpm => 0.74 + 0.62 * rpm - 0.44 * rpm * rpm; // ~0.8 at idle, peak ~0.96 @ 0.7

function initState(s) {
  return {
    yawRate: 0, steerAngle: 0, steerInput: 0, gear: 1, rpm: 0.13, rpmTarget: 0.13, shiftTimer: 0,
    throttleLoad: 0, rearGrip: 1, axF: 0, ayF: 0, ax: 0, ay: 0,
    pitch: 0, pitchVel: 0, roll: 0, rollVel: 0, slip: 0, skid: 0, drifting: false, speed: 0,
    ...s,
  };
}

/** One frame of vehicle dynamics. Sub-steps internally at <= 1/240 s. Returns a NEW state object. */
export function stepVehicle2(state, input, cfg = DEFAULT_VEHICLE2, dt = 1 / 60) {
  if (!(dt > 0)) return { ...state };
  dt = Math.min(dt, 0.1);
  const c = cfg === DEFAULT_VEHICLE2 ? cfg : { ...DEFAULT_VEHICLE2, ...cfg };
  const s = initState(state);
  const n = Math.max(1, Math.ceil(dt / SUBSTEP - 1e-6));
  const h = dt / n;
  const inp = {
    throttle: clamp(+input.throttle || 0, -1, 1), steer: clamp(+input.steer || 0, -1, 1),
    handbrake: !!input.handbrake, drift: !!input.drift,
  };
  for (let i = 0; i < n; i++) substep(s, inp, c, h);
  for (const k of ['x', 'z', 'heading', 'vx', 'vz', 'yawRate']) if (!Number.isFinite(s[k])) return { ...initState(state), vx: 0, vz: 0, yawRate: 0 };
  return s;
}

function substep(s, inp, c, h) {
  const m = c.mass, a = c.cgToFront, b = c.cgToRear, L = a + b;
  const Iz = m * a * b * c.inertiaScale;
  const ch = Math.cos(s.heading), sh = Math.sin(s.heading);
  const fx = ch, fz = -sh, lx = -sh, lz = -ch;
  let u = s.vx * fx + s.vz * fz;      // forward speed
  let v = s.vx * lx + s.vz * lz;      // lateral speed (left +)
  let r = s.yawRate;
  const speed = Math.hypot(u, v);
  const au = Math.abs(u);
  const beta = speed > 1.5 ? Math.atan2(v, Math.max(au, 0.1)) : 0; // body slip folded to +-90deg (velocity left of nose = +)
  const betaT = speed > 1.5 ? Math.atan2(v, u) : 0;                 // true slip, +-180deg

  // ---- gear / direction logic: throttle<0 brakes, then reverses when (almost) stopped ----
  const thrIn = inp.throttle;
  let drive = 0, brake = 0;
  if (thrIn > 0) {
    if (s.gear === -1) { if (u < -0.6) brake = thrIn; else { s.gear = 1; drive = thrIn; } }
    else drive = thrIn;
  } else if (thrIn < 0) {
    if (s.gear >= 1) { if (u > 0.6) brake = -thrIn; else { s.gear = -1; drive = -thrIn; } }
    else drive = -thrIn;
  }
  s.throttleLoad = approach(s.throttleLoad, drive, drive > s.throttleLoad ? 7 : 12, h);

  // ---- steering: smooth ramp, speed-sensitive lock, countersteer assist ----
  const rampRate = (Math.abs(inp.steer) < Math.abs(s.steerInput) || inp.steer * s.steerInput < 0 ? c.steerReturn : c.steerRate) / (1 + au / 45);
  s.steerInput = approach(s.steerInput, inp.steer, rampRate, h);
  const lock = c.steerHigh + (c.steerLow - c.steerHigh) / (1 + au / c.steerSpeedRef);
  // auto-countersteer: full when the player releases or countersteers, reduced when steering into the slide, off on handbrake
  const intoSlide = s.steerInput * beta < 0 ? Math.abs(s.steerInput) : 0;
  const assistW = inp.handbrake ? 0 : clamp((u - 4) / 6, 0, 1) * c.countersteerAssist * (1 - 0.8 * intoSlide);
  let delta = s.steerInput * lock + assistW * clamp(beta, -0.7, 0.7);
  delta = clamp(delta, -c.steerLow, c.steerLow);
  s.steerAngle = delta;

  // ---- rear grip state (drift / handbrake) ----
  const sliding = inp.handbrake || inp.drift;
  const gripTarget = inp.handbrake ? c.handbrakeRearGrip : inp.drift && u > 6 ? c.driftRearGrip : 1;
  s.rearGrip = approach(s.rearGrip, gripTarget, gripTarget < s.rearGrip ? c.gripDrop : c.gripRecovery, h);

  // ---- loads with weight transfer (filtered accel = suspension lag) ----
  s.axF += (s.ax - s.axF) * (1 - Math.exp(-h / 0.11));
  const shift = m * clamp(s.axF, -12, 12) * c.cgHeight / L;
  const Fzf = Math.max(0.15 * m * G, m * G * b / L - shift);
  const Fzr = Math.max(0.15 * m * G, m * G * a / L + shift);
  const muF = c.gripFront, muR = c.gripRear * s.rearGrip;

  // ---- engine & gearbox ----
  const tops = c.gearTops, nG = tops.length;
  if (s.shiftTimer > 0) s.shiftTimer -= h;
  let rpmT;
  // wheel speed: in a slide the driven wheels spin up toward road speed, so rpm doesn't collapse
  const wheelV = au + Math.max(0, speed - au) * (drive > 0 ? 0.9 : 0.6);
  const holdGear = Math.abs(beta) > 0.2 || inp.handbrake;
  if (s.gear >= 1) {
    const g = s.gear - 1;
    rpmT = Math.max(c.idleRpm, wheelV / tops[g]);
    if (s.gear === 1) rpmT = Math.max(rpmT, c.idleRpm + s.throttleLoad * 0.45); // clutch slip at launch
    if (s.shiftTimer <= 0) {
      if (wheelV / tops[g] > c.upshiftRpm && s.gear < nG && drive > 0) { s.gear++; s.shiftTimer = c.shiftTime; }
      else if (!holdGear && s.gear > 1 && wheelV / tops[g] < (drive > 0.5 ? c.downshiftRpm : c.downshiftRpm * 0.75) && wheelV / tops[g - 1] < c.upshiftRpm - 0.12) { s.gear--; s.shiftTimer = c.shiftTime * 0.6; }
    }
  } else {
    rpmT = Math.max(c.idleRpm, au / (tops[0] * 0.9), c.idleRpm + s.throttleLoad * 0.35);
  }
  s.rpmTarget = clamp(rpmT, 0, 1.02);

  let FxR = 0, FxF = 0;
  const shifting = s.shiftTimer > 0;
  if (drive > 0 && !inp.handbrake) {
    if (s.gear >= 1) {
      if (!shifting) {
        const g = s.gear - 1, rpm = wheelV / tops[g];
        const limiter = clamp((1.0 - rpm) / 0.025, 0, 1);
        FxR = m * c.engineAccel * torqueCurve(Math.max(rpm, c.idleRpm)) * (tops[0] / tops[g]) * s.throttleLoad * limiter;
      }
    } else if (u > -c.reverseMaxSpeed) {
      FxR = -m * c.reverseAccel * s.throttleLoad * clamp((c.reverseMaxSpeed + u) / 2, 0, 1);
    }
    FxR = clamp(FxR, -muR * Fzr * c.tractionLimit, muR * Fzr * c.tractionLimit);
  } else if (s.gear >= 1 && !inp.handbrake && u > 0.5) {
    const rpm = wheelV / tops[s.gear - 1];
    FxR = -m * c.engineBrake * clamp(rpm, 0, 1) * clamp(rpm, 0, 1);
  }
  const dirU = u >= 0 ? 1 : -1;
  if (brake > 0) {
    const B = m * c.brakeDecel * brake;
    FxF -= dirU * Math.min(B * c.brakeBias, muF * Fzf * 1.05);
    FxR -= dirU * Math.min(B * (1 - c.brakeBias), muR * Fzr * 1.05);
  }
  if (inp.handbrake && au > 0.05) FxR -= dirU * Math.min(m * c.handbrakeDecel, muR * Fzr);
  // never let braking reverse the car within a substep
  const stopF = m * au / h;
  if (brake > 0 || inp.handbrake) { FxF = clamp(FxF, -stopF, stopF); FxR = clamp(FxR, -stopF, stopF); }
  let Fres = -dirU * (m * c.rolling * Math.min(1, au) + m * c.aeroDrag * speed * speed);

  // ---- lateral tyre forces (single-track model) ----
  let Fyf = 0, Fyr = 0;
  const C = c.tireShape;
  const tyre = (alpha, mu, Fz, stiff, Fx, comboK) => {
    const Bc = stiff / (C * mu);
    const avail = Math.sqrt(Math.max(0.08, 1 - Math.pow(comboK * Fx / (mu * Fz), 2)));
    return -mu * Fz * avail * Math.sin(C * Math.atan(Bc * alpha));
  };
  // slip angles from the actual tyre contact velocities (valid forwards, sliding sideways or backwards)
  const cdl = Math.cos(delta), sdl = Math.sin(delta), vfy = v + a * r;
  const vfLong = u * cdl + vfy * sdl, vfLat = -u * sdl + vfy * cdl;
  const alphaF = Math.atan2(vfLat, Math.max(Math.abs(vfLong), 3));
  const alphaR = Math.atan2(v - b * r, Math.max(au, 3));
  Fyf = tyre(alphaF, muF, Fzf, c.stiffnessFront, FxF, c.comboGrip);
  Fyr = tyre(alphaR, muR, Fzr, c.stiffnessRear, FxR, inp.handbrake ? 1 : c.comboGrip);
  const cd = Math.cos(delta), sd = Math.sin(delta);
  const axB = (FxF * cd + FxR - Fyf * sd + Fres) / m;
  const ayB = (Fyf * cd + FxF * sd + Fyr) / m;
  let Mz = a * (Fyf * cd + FxF * sd) - b * Fyr;

  // ---- arcade assists ----
  if (speed > 4) {
    // drift initiation kick (Shift + steer), and stabiliser keeping the angle controllable
    if (inp.drift && Math.abs(inp.steer) > 0.3 && Math.abs(beta) < 0.25 && u > 9) Mz += Iz * c.driftKick * Math.sign(inp.steer) * (1 - Math.abs(beta) / 0.25);
    if (inp.handbrake && Math.abs(inp.steer) > 0.3 && Math.abs(beta) < 0.5) Mz += Iz * c.handbrakeKick * Math.sign(inp.steer) * (1 - Math.abs(beta) / 0.5);
    const maxA = inp.handbrake ? c.handbrakeMaxAngle : c.maxDriftAngle;
    const over = sliding ? betaT - clamp(betaT, -maxA, maxA) : 0;     // only while Shift/Space held
    Mz += Iz * c.driftStabilizer * over * 4;                         // spring back inside the max angle...
    Mz -= Iz * 10 * r * clamp(Math.abs(over) * 8, 0, 1);             // ...critically damped so it never snaps
    // grip-mode recovery: once Shift/Space are released, stop the rotation and let the velocity swing
    // round to the nose (arcade "catch") instead of snapping the nose back to the old direction.
    if (!sliding) {
      const w = clamp((u - 4) / 8, 0, 1);
      const excess = u > 0 ? beta - clamp(beta, -0.06, 0.06) : 0;
      Mz += Iz * c.stability * w * excess * 2;                       // gentle straightening for small slips
      const big = clamp((Math.abs(beta) - 0.1) * 4, 0, 1);           // 0 in normal cornering, 1 in a slide
      Mz -= Iz * c.recoverYawDamp * big * r * (1 + 2 * clamp(Math.abs(betaT) - 1.2, 0, 1));
      if (Math.abs(s.steerInput) < 0.05) Mz -= Iz * c.stability * w * 0.6 * r;
    }
  }

  // ---- integrate (semi-implicit) ----
  u += (axB + v * r) * h;
  v += (ayB - u * r) * h;
  r += (Mz / Iz) * h;

  // low speed / reverse: blend to kinematic bicycle so parking and reversing are crisp
  const kinW = u < 0 && s.gear === -1 ? 1 : clamp(1 - (speed - 2) / 4, 0, 1);
  if (kinW > 0) {
    const rKin = u * Math.tan(delta) / L;
    r += (rKin - r) * kinW;
    v *= Math.exp(-14 * kinW * h);
  }
  // drift momentum: while sliding, bleed some lateral velocity into forward so drifts keep speed
  if (sliding && u > 5 && !inp.handbrake) {
    const k = c.driftMomentum * Math.abs(beta) * h;
    const lost = v * k; v -= lost; u += Math.abs(lost) * 0.85;
  }
  // recovery alignment: after a slide, swing the velocity round toward the nose (sideways speed is
  // mostly scrubbed, forward speed kept) so the car drives off where it points instead of snapping back
  if (!sliding && speed > 3) {
    // up to ~110deg the car drives off nose-first; beyond that it settles rolling backwards
    const toNose = Math.abs(betaT) < 1.9, bA = toNose ? Math.abs(betaT) : Math.abs(beta);
    const big = clamp((bA - 0.1) * 4, 0, 1);
    if (big > 0) {
      const k = 1 - Math.exp(-c.recoverAlign * big * h);
      const nv = v * (1 - k), keep = 1 - k * (0.15 + 0.5 * Math.min(bA, 1.6));
      const nu = Math.sqrt(Math.max(0, speed * speed * keep * keep - nv * nv));
      v = nv; u = toNose ? Math.max(u, nu) : -Math.max(-u, nu);
    }
  }
  if (Math.abs(u) < 0.02 && drive === 0 && Math.abs(v) < 0.02) { u = 0; v = 0; r *= 0.5; }

  s.heading += r * h;
  const nc = Math.cos(s.heading), ns = Math.sin(s.heading);
  s.vx = nc * u - ns * v;
  s.vz = -ns * u - nc * v;
  s.x += s.vx * h; s.z += s.vz * h;
  s.yawRate = r;

  // ---- derived / visual state ----
  s.ax = axB; s.ay = ayB;
  s.ayF += (ayB - s.ayF) * (1 - Math.exp(-h / 0.12));
  s.speed = Math.hypot(u, v);
  s.slip = s.speed > 1.5 ? Math.atan2(v, Math.max(Math.abs(u), 0.1)) : 0;
  s.drifting = Math.abs(s.slip) > 0.18 && s.speed > 6;
  const tyreUse = Math.max(Math.abs(alphaR) / 0.16, Math.abs(alphaF) / 0.2);
  s.skid = clamp(Math.max((tyreUse - 0.9) * 1.2, (Math.abs(s.slip) - 0.1) * 2.5, inp.handbrake && au > 3 ? 0.7 : 0, brake > 0.8 && au > 25 ? 0.15 : 0), 0, 1);
  s.rpm = Math.min(1, approach(s.rpm, s.rpmTarget, shifting ? 4 : 3.2, h));
  if (shifting && s.rpm > s.rpmTarget) s.rpm = approach(s.rpm, s.rpmTarget, 6, h);
  // suspension: damped springs driven by body accelerations
  const wp = 2 * Math.PI * c.pitchFreq, wr = 2 * Math.PI * c.rollFreq;
  s.pitchVel += (wp * wp * (c.pitchGain * axB - s.pitch) - 2 * c.bodyDamping * wp * s.pitchVel) * h;
  s.pitch = clamp(s.pitch + s.pitchVel * h, -c.maxPitch, c.maxPitch);
  s.rollVel += (wr * wr * (c.rollGain * ayB - s.roll) - 2 * c.bodyDamping * wr * s.rollVel) * h;
  s.roll = clamp(s.roll + s.rollVel * h, -c.maxRoll, c.maxRoll);
}

/** Visual body tilt in radians. pitch > 0 = nose up (squat), roll > 0 = leaning onto the right side.
 *  lift (metres) raises the mesh so the lowest corner stays on the road when the whole model is tilted. */
export function bodyMotion(state, cfg = DEFAULT_VEHICLE2) {
  const slip = state.slip || 0, pitch = state.pitch || 0, roll = state.roll || 0;
  return {
    pitch, roll,
    lift: Math.abs(Math.sin(pitch)) * (cfg.halfLength || 2.3) * 0.9 + Math.abs(Math.sin(roll)) * (cfg.halfWidth || 0.9) * 0.9,
    yawOffset: state.drifting ? clamp(-slip * 0.08, -0.05, 0.05) : 0, // exaggerate drift angle slightly
  };
}

/** Chase-camera hints. fovBoost in degrees, shake 0..1, lookAhead metres along velocity, lookYaw radians. */
export function cameraHints(state) {
  const sp = state.speed != null ? state.speed : Math.hypot(state.vx || 0, state.vz || 0);
  const slip = state.slip || 0;
  return {
    fovBoost: clamp(sp * 0.22, 0, 13) + clamp(Math.abs(slip) * 5, 0, 3) + (state.shiftTimer > 0 && state.throttleLoad > 0.5 ? -0.8 : 0),
    shake: clamp(clamp((sp - 30) / 25, 0, 1) * 0.35 + (state.skid || 0) * 0.45 + Math.abs(state.axF || 0) / 90, 0, 1),
    lookAhead: clamp(2 + sp * 0.11, 2, 8),
    lookYaw: clamp(slip * 0.45, -0.4, 0.4) * (sp > 5 ? 1 : 0), // swing toward the direction of travel in drifts
  };
}
