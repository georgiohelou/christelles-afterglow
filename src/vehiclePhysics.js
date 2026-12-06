/*
 * Arcade car dynamics adapted from the MIT-licensed VehicleModel.ts in
 * depixeled-chris/gta7 (Copyright 2026 Chris Sparks).
 * The original copyright and MIT license are preserved in LICENSE.
 */
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const DEFAULT_VEHICLE = {
  enginePower: 13,
  brakePower: 34,
  reverseMaxSpeed: 16,
  maxSpeed: 48,
  drag: 0.06,
  rollingResistance: 4,
  turnRate: 2.7,
  gripSpeed: 9,
  gripNormal: 10,
  gripHandbrake: 0.7,
  handbrakeDrag: 4,
  handbrakeSteer: 1.4
};
export function stepVehicle(state, input, cfg = DEFAULT_VEHICLE, dt = 1 / 60) {
  const throttle = clamp(input.throttle, -1, 1);
  const steer = clamp(input.steer, -1, 1);
  let vx = state.vx, vz = state.vz;
  const cosH = Math.cos(state.heading), sinH = Math.sin(state.heading);
  const fx = cosH, fz = -sinH;
  const vForward = vx * fx + vz * fz;
  if (throttle !== 0) {
    const opposing = (vForward > 1e-4 && throttle < 0) || (vForward < -1e-4 && throttle > 0);
    const accel = opposing ? cfg.brakePower : cfg.enginePower;
    vx += fx * throttle * accel * dt;
    vz += fz * throttle * accel * dt;
  }
  const speed = Math.hypot(vx, vz);
  if (speed > 1e-5) {
    const decel = (cfg.rollingResistance + (input.handbrake ? cfg.handbrakeDrag : 0)) * dt;
    const factor = Math.max(0, 1 - decel / speed);
    vx *= factor; vz *= factor;
  }
  vx -= vx * cfg.drag * dt; vz -= vz * cfg.drag * dt;
  const authority = clamp(Math.hypot(vx, vz) / cfg.gripSpeed, 0, 1);
  const dir = vForward < -1e-4 && !input.handbrake ? -1 : 1;
  const steerMul = input.handbrake ? cfg.handbrakeSteer : 1;
  const heading = state.heading + steer * cfg.turnRate * authority * dir * steerMul * dt;
  const nfx = Math.cos(heading), nfz = -Math.sin(heading);
  const nrx = Math.sin(heading), nrz = Math.cos(heading);
  let forward = vx * nfx + vz * nfz;
  let lateral = vx * nrx + vz * nrz;
  lateral *= Math.exp(-(input.handbrake ? cfg.gripHandbrake : cfg.gripNormal) * dt);
  forward = clamp(forward, -cfg.reverseMaxSpeed, cfg.maxSpeed);
  vx = nfx * forward + nrx * lateral;
  vz = nfz * forward + nrz * lateral;
  return { x: state.x + vx * dt, z: state.z + vz * dt, heading, vx, vz };
}

