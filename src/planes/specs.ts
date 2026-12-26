/**
 * What each aircraft weighs, how it flies and where its wheels are.
 * Units: metres, kilograms, newtons, watts, metres per second, degrees.
 * Body axes: x right, y up, z back; the origin is the centre of gravity.
 */
export interface FlapStep { name: string; deg: number; cl: number; cd: number; max: number }
export interface Wheel { p: [number, number, number]; steer?: boolean; brake?: boolean; travel: number }
export interface Engine { p: [number, number, number]; thrust?: number; power?: number }
export interface PlaneSpec {
  /** Computers fly it in real life too, so they stay on in Real mode */
  fbw?: boolean;
  id: string; name: string; blurb: string; role: string; livery: number;
  kind: 'airliner' | 'light' | 'fighter';
  control: 'yoke' | 'stick' | 'sidestick';
  mass: number; S: number; b: number; c: number; L: number;
  cl0: number; cla: number; stall: number; cd0: number; k: number; mdd: number;
  flaps: FlapStep[]; takeoffFlap: number; landFlap: number;
  engines: Engine[]; prop: boolean; spool: number; burner?: number; reverse: boolean; spoilers: boolean;
  vr: number; vapp: number; cruise: number; vmo: number; ceiling: number;
  wheels: Wheel[]; retract: boolean; gearTime: number; gearMax: number;
  roll: number; /** top roll rate, rad/s */ g: number; bank: number;
  points: [number, number, number][]; // nose, tail, wingtips, belly
  eye: [number, number, number]; cam: number;
}
const f = (name: string, deg: number, cl: number, cd: number, max: number): FlapStep => ({ name, deg, cl, cd, max });
const KT = 0.5144;

export const SPECS: PlaneSpec[] = [
  {
    id: 'c172', name: 'Cessna 172', role: 'Light trainer', blurb: 'Slow, forgiving and happy on any runway. The best place to learn.', livery: 0,
    kind: 'light', control: 'yoke', mass: 1050, S: 16.2, b: 11, c: 1.47, L: 8.3,
    cl0: 0.32, cla: 4.9, stall: 16, cd0: 0.031, k: 0.054, mdd: 0.5,
    flaps: [f('UP', 0, 0, 0, 999), f('10', 10, 0.25, 0.012, 110 * KT), f('20', 20, 0.45, 0.028, 100 * KT), f('30', 30, 0.65, 0.055, 85 * KT)], takeoffFlap: 1, landFlap: 3,
    engines: [{ p: [0, 0.1, -2.3], power: 134000 }], prop: true, spool: 0.9, reverse: false, spoilers: false,
    vr: 28, vapp: 34, cruise: 63, vmo: 80, ceiling: 1500,
    wheels: [{ p: [0, -1.28, -1.55], steer: true, travel: 0.18 }, { p: [-1.28, -1.28, 0.42], brake: true, travel: 0.18 }, { p: [1.28, -1.28, 0.42], brake: true, travel: 0.18 }],
    retract: false, gearTime: 1, gearMax: 999, roll: 1.1, g: 3.5, bank: 60,
    points: [[0, -0.5, -2.6], [0, 0.1, 5.4], [-5.5, 1.1, 0], [5.5, 1.1, 0], [0, -0.75, 0]], eye: [-0.28, 0.62, -0.35], cam: 13,
  },
  {
    id: 'b737', name: 'Boeing 737', role: 'Short-haul jet', blurb: 'The everyday workhorse. Delhi to Mumbai is what it was made for.', livery: 1,
    kind: 'airliner', control: 'yoke', mass: 62000, S: 125, b: 35.8, c: 4, L: 39.5,
    cl0: 0.2, cla: 5.2, stall: 14.5, cd0: 0.021, k: 0.041, mdd: 0.8,
    flaps: [f('UP', 0, 0, 0, 999), f('5', 8, 0.45, 0.012, 250 * KT), f('15', 18, 0.75, 0.028, 210 * KT), f('30', 30, 1.05, 0.055, 185 * KT), f('40', 40, 1.25, 0.085, 170 * KT)], takeoffFlap: 1, landFlap: 3,
    engines: [{ p: [-4.83, -1.7, -4.2], thrust: 117000 }, { p: [4.83, -1.7, -4.2], thrust: 117000 }], prop: false, spool: 0.26, reverse: true, spoilers: true,
    vr: 71, vapp: 73, cruise: 235, vmo: 340 * KT, ceiling: 3700,
    wheels: [{ p: [0, -3.55, -14.6], steer: true, travel: 0.4 }, { p: [-2.86, -3.55, 1.15], brake: true, travel: 0.5 }, { p: [2.86, -3.55, 1.15], brake: true, travel: 0.5 }],
    retract: true, gearTime: 7, gearMax: 270 * KT, roll: 0.42, g: 2.5, bank: 45,
    points: [[0, -1.2, -18.6], [0, 0.3, 17.5], [-17.8, 0.6, 5], [17.8, 0.6, 5], [0, -2.05, 0], [-4.83, -2.85, -4], [4.83, -2.85, -4]], eye: [-0.55, 1.05, -16.6], cam: 48,
  },
  {
    id: 'a320', fbw: true, name: 'Airbus A320', role: 'Short-haul jet', blurb: 'Sidestick, smooth manners and the busiest routes on Earth.', livery: 2,
    kind: 'airliner', control: 'sidestick', mass: 61000, S: 122.6, b: 35.8, c: 4.2, L: 37.6,
    cl0: 0.2, cla: 5.2, stall: 14.5, cd0: 0.021, k: 0.04, mdd: 0.8,
    flaps: [f('UP', 0, 0, 0, 999), f('1', 8, 0.45, 0.012, 230 * KT), f('2', 16, 0.72, 0.026, 200 * KT), f('3', 24, 0.95, 0.045, 185 * KT), f('FULL', 36, 1.2, 0.078, 177 * KT)], takeoffFlap: 1, landFlap: 4,
    engines: [{ p: [-5.75, -1.75, -3.4], thrust: 118000 }, { p: [5.75, -1.75, -3.4], thrust: 118000 }], prop: false, spool: 0.26, reverse: true, spoilers: true,
    vr: 70, vapp: 70, cruise: 235, vmo: 350 * KT, ceiling: 3700,
    wheels: [{ p: [0, -3.75, -12], steer: true, travel: 0.4 }, { p: [-3.8, -3.75, 1.05], brake: true, travel: 0.5 }, { p: [3.8, -3.75, 1.05], brake: true, travel: 0.5 }],
    retract: true, gearTime: 7, gearMax: 280 * KT, roll: 0.42, g: 2.5, bank: 45,
    points: [[0, -1.2, -16.6], [0, 0.5, 18], [-17.8, 0.7, 5], [17.8, 0.7, 5], [0, -2.1, 0], [-5.75, -2.95, -3.4], [5.75, -2.95, -3.4]], eye: [-0.55, 1.05, -14.7], cam: 46,
  },
  {
    id: 'b747', name: 'Boeing 747', role: 'Jumbo jet', blurb: 'Four engines, eighteen wheels and the most famous hump in the sky.', livery: 3,
    kind: 'airliner', control: 'yoke', mass: 255000, S: 525, b: 64.4, c: 9, L: 70.7,
    cl0: 0.2, cla: 5, stall: 15, cd0: 0.019, k: 0.045, mdd: 0.85,
    flaps: [f('UP', 0, 0, 0, 999), f('10', 10, 0.45, 0.014, 240 * KT), f('20', 20, 0.75, 0.032, 225 * KT), f('30', 30, 1.05, 0.062, 180 * KT)], takeoffFlap: 1, landFlap: 3,
    engines: [[-20.8, -2.1, 3], [-11.7, -3, -6.5], [11.7, -3, -6.5], [20.8, -2.1, 3]].map(p => ({ p: p as [number, number, number], thrust: 270000 })), prop: false, spool: 0.2, reverse: true, spoilers: true,
    vr: 78, vapp: 77, cruise: 250, vmo: 365 * KT, ceiling: 3900,
    wheels: [{ p: [0, -5.6, -24], steer: true, travel: 0.5 }, { p: [-5.5, -5.6, 1.2], brake: true, travel: 0.6 }, { p: [5.5, -5.6, 1.2], brake: true, travel: 0.6 }, { p: [-1.9, -5.6, 4.2], brake: true, travel: 0.6 }, { p: [1.9, -5.6, 4.2], brake: true, travel: 0.6 }],
    retract: true, gearTime: 9, gearMax: 270 * KT, roll: 0.3, g: 2.3, bank: 40,
    points: [[0, -1.5, -31.5], [0, 1.2, 34], [-32, 1.5, 14], [32, 1.5, 14], [0, -3.4, 0], [-11.7, -4.4, -6.5], [11.7, -4.4, -6.5], [-20.8, -3.5, 3], [20.8, -3.5, 3]], eye: [-0.6, 4.3, -27.4], cam: 88,
  },
  {
    id: 'a380', fbw: true, name: 'Airbus A380', role: 'Double-decker', blurb: 'The largest airliner ever built. Give it time and a long runway.', livery: 4,
    kind: 'airliner', control: 'sidestick', mass: 395000, S: 845, b: 79.8, c: 11.5, L: 72.7,
    cl0: 0.22, cla: 4.9, stall: 15, cd0: 0.019, k: 0.048, mdd: 0.86,
    flaps: [f('UP', 0, 0, 0, 999), f('1', 8, 0.4, 0.012, 260 * KT), f('2', 17, 0.7, 0.028, 220 * KT), f('3', 25, 0.9, 0.046, 196 * KT), f('FULL', 33, 1.1, 0.068, 182 * KT)], takeoffFlap: 1, landFlap: 4,
    engines: [[-25.7, -2.6, 2.5], [-14.8, -3.2, -7.5], [14.8, -3.2, -7.5], [25.7, -2.6, 2.5]].map(p => ({ p: p as [number, number, number], thrust: 330000 })), prop: false, spool: 0.18, reverse: true, spoilers: true,
    vr: 74, vapp: 72, cruise: 250, vmo: 340 * KT, ceiling: 3900,
    wheels: [{ p: [0, -6.3, -27], steer: true, travel: 0.5 }, { p: [-6.2, -6.3, 0.9], brake: true, travel: 0.6 }, { p: [6.2, -6.3, 0.9], brake: true, travel: 0.6 }, { p: [-2.6, -6.3, 4.4], brake: true, travel: 0.6 }, { p: [2.6, -6.3, 4.4], brake: true, travel: 0.6 }],
    retract: true, gearTime: 10, gearMax: 250 * KT, roll: 0.26, g: 2.2, bank: 40,
    points: [[0, -1.5, -33], [0, 2, 37], [-39, 2.5, 15], [39, 2.5, 15], [0, -4.1, 0], [-14.8, -4.9, -7.5], [14.8, -4.9, -7.5], [-25.7, -4.2, 2.5], [25.7, -4.2, 2.5]], eye: [-0.6, 1.2, -31], cam: 96,
  },
  {
    id: 'dash8', name: 'Dash 8', role: 'Turboprop', blurb: 'Quick to climb and good on short runways. Lovely in the hills.', livery: 5,
    kind: 'airliner', control: 'yoke', mass: 26000, S: 63, b: 28.4, c: 2.4, L: 32.8,
    cl0: 0.3, cla: 5.6, stall: 15, cd0: 0.024, k: 0.034, mdd: 0.66,
    flaps: [f('UP', 0, 0, 0, 999), f('5', 6, 0.4, 0.012, 200 * KT), f('15', 16, 0.75, 0.03, 172 * KT), f('35', 35, 1.15, 0.075, 158 * KT)], takeoffFlap: 1, landFlap: 3,
    engines: [{ p: [-4.4, 0.75, -4.4], power: 3300000 }, { p: [4.4, 0.75, -4.4], power: 3300000 }], prop: true, spool: 0.5, reverse: true, spoilers: true,
    vr: 60, vapp: 61, cruise: 180, vmo: 282 * KT, ceiling: 2700,
    wheels: [{ p: [0, -3.2, -13.2], steer: true, travel: 0.35 }, { p: [-4.4, -3.2, 0.95], brake: true, travel: 0.45 }, { p: [4.4, -3.2, 0.95], brake: true, travel: 0.45 }],
    retract: true, gearTime: 6, gearMax: 215 * KT, roll: 0.6, g: 2.5, bank: 45,
    points: [[0, -0.9, -15.4], [0, 0.4, 15.5], [-14.2, 1.8, 0], [14.2, 1.8, 0], [0, -1.6, 0]], eye: [-0.5, 0.75, -13.7], cam: 40,
  },
  {
    id: 'bizjet', name: 'Citation Jet', role: 'Business jet', blurb: 'Light, fast and eager. Climbs like it is late for a meeting.', livery: 6,
    kind: 'airliner', control: 'yoke', mass: 6300, S: 27.3, b: 16.3, c: 1.8, L: 15.6,
    cl0: 0.22, cla: 5.1, stall: 15, cd0: 0.022, k: 0.043, mdd: 0.74,
    flaps: [f('UP', 0, 0, 0, 999), f('15', 15, 0.4, 0.016, 200 * KT), f('35', 35, 0.85, 0.06, 161 * KT)], takeoffFlap: 1, landFlap: 2,
    engines: [{ p: [-1.55, 0.55, 3.1], thrust: 13500 }, { p: [1.55, 0.55, 3.1], thrust: 13500 }], prop: false, spool: 0.36, reverse: true, spoilers: true,
    vr: 53, vapp: 56, cruise: 215, vmo: 278 * KT, ceiling: 3800,
    wheels: [{ p: [0, -1.5, -5.2], steer: true, travel: 0.22 }, { p: [-2.4, -1.5, 0.5], brake: true, travel: 0.26 }, { p: [2.4, -1.5, 0.5], brake: true, travel: 0.26 }],
    retract: true, gearTime: 5, gearMax: 200 * KT, roll: 0.95, g: 3, bank: 50,
    points: [[0, -0.5, -7.2], [0, 0.4, 7], [-8.1, -0.2, 0.5], [8.1, -0.2, 0.5], [0, -0.95, 0]], eye: [-0.36, 0.52, -4.75], cam: 22,
  },
  {
    id: 'f16', fbw: true, name: 'F-16', role: 'Fighter', blurb: 'Afterburner, sidestick and more thrust than sense.', livery: 7,
    kind: 'fighter', control: 'sidestick', mass: 11500, S: 34, b: 9.96, c: 3.45, L: 15,
    cl0: 0.08, cla: 4, stall: 24, cd0: 0.021, k: 0.12, mdd: 0.95,
    flaps: [f('UP', 0, 0, 0, 999), f('HALF', 10, 0.18, 0.012, 300 * KT), f('FULL', 20, 0.34, 0.03, 260 * KT)], takeoffFlap: 1, landFlap: 2,
    engines: [{ p: [0, 0, 5], thrust: 76000 }], burner: 129000, prop: false, spool: 0.55, reverse: false, spoilers: true,
    vr: 72, vapp: 77, cruise: 330, vmo: 750 * KT, ceiling: 4600,
    wheels: [{ p: [0, -1.85, -3.3], steer: true, travel: 0.25 }, { p: [-1.18, -1.85, 0.72], brake: true, travel: 0.3 }, { p: [1.18, -1.85, 0.72], brake: true, travel: 0.3 }],
    retract: true, gearTime: 4, gearMax: 300 * KT, roll: 3.4, g: 8, bank: 180,
    points: [[0, 0, -8.6], [0, 0.1, 6.2], [-5, 0, 1.5], [5, 0, 1.5], [0, -1.1, 0]], eye: [0, 1.02, -3.6], cam: 21,
  },
  {
    id: 'spitfire', name: 'Spitfire', role: '1940s fighter', blurb: 'A tail-dragger with elliptical wings and a proper roar.', livery: 8,
    kind: 'fighter', control: 'stick', mass: 3000, S: 22.5, b: 11.2, c: 2.1, L: 9.1,
    cl0: 0.16, cla: 4.6, stall: 17, cd0: 0.021, k: 0.066, mdd: 0.72,
    flaps: [f('UP', 0, 0, 0, 999), f('DOWN', 60, 0.55, 0.075, 140 * KT)], takeoffFlap: 0, landFlap: 1,
    engines: [{ p: [0, 0.05, -3], power: 1050000 }], prop: true, spool: 0.9, reverse: false, spoilers: false,
    vr: 42, vapp: 46, cruise: 140, vmo: 400 * KT, ceiling: 3300,
    wheels: [{ p: [0, -0.62, 5.3], steer: true, travel: 0.12 }, { p: [-0.95, -1.75, -0.85], brake: true, travel: 0.26 }, { p: [0.95, -1.75, -0.85], brake: true, travel: 0.26 }],
    retract: true, gearTime: 5, gearMax: 160 * KT, roll: 2, g: 6, bank: 180,
    points: [[0, -0.6, -3.1], [0, 0, 5.7], [-5.6, 0.1, 0], [5.6, 0.1, 0], [0, -0.75, 0]], eye: [0, 0.95, 0.75], cam: 15,
  },
  {
    id: 'concorde', name: 'Concorde', role: 'Supersonic', blurb: 'Delta wing, drooping nose, twice the speed of sound.', livery: 9,
    kind: 'airliner', control: 'yoke', mass: 112000, S: 358, b: 25.6, c: 27.7, L: 61.7,
    cl0: 0, cla: 3.4, stall: 25, cd0: 0.0125, k: 0.16, mdd: 0.97,
    flaps: [f('UP', 0, 0, 0, 999), f('5 DROOP', 0, 0.02, 0.006, 325 * KT), f('12 DROOP', 0, 0.03, 0.012, 270 * KT)], takeoffFlap: 1, landFlap: 2,
    engines: [[-6.3, -2, 13], [-4.3, -2, 13], [4.3, -2, 13], [6.3, -2, 13]].map(p => ({ p: p as [number, number, number], thrust: 140000 })), burner: 176000, prop: false, spool: 0.32, reverse: true, spoilers: true,
    vr: 92, vapp: 90, cruise: 590, vmo: 530 * KT, ceiling: 5200,
    wheels: [{ p: [0, -4.4, -16.8], steer: true, travel: 0.45 }, { p: [-3.86, -4.4, 1.4], brake: true, travel: 0.55 }, { p: [3.86, -4.4, 1.4], brake: true, travel: 0.55 }],
    retract: true, gearTime: 8, gearMax: 270 * KT, roll: 0.55, g: 2.5, bank: 45,
    points: [[0, -1, -31], [0, 1.1, 28], [-12.8, -1, 14], [12.8, -1, 14], [0, -2.3, 0]], eye: [-0.45, 0.95, -23.6], cam: 72,
  },
];
export const specById = (id: string) => SPECS.find(s => s.id === id) ?? SPECS[1];
export { KT };
