// Physics. Units: a die is 2 wide with mass 1. The floor is z = 0 and gravity is -z.

const ROUND = 0.22;              // die corner radius, shared with mesh and shaders
const CORE = 1 - ROUND;          // a die is a box of this half-size inflated by ROUND
const GRAVITY = 50, DT = 1 / 720, ITERATIONS = 10;
const CEILING = 14;               // highest a bounce can carry a die; the camera is at 30
const INV_INERTIA = 1.5;         // a cube's inertia is the same about every axis: 2/3
const FLOOR = { material: 'floor', bounce: 0.45, friction: 0.45 };
const SLIPPERY = { material: 'floor', bounce: 0, friction: 0.02 };  // floor under a die that needs to drop flat
const WALL = { material: 'wall', bounce: 0.5, friction: 0.1 };    // slippery, so dice don't rest leaning
const DIE = { material: 'die', bounce: 0.4, friction: 0.1 };

const box = { x: 6, y: 6 };      // half extents of the floor; set from the viewport
const dice = [
    { pos: [-1.8, 0, 1], q: [0, 0, 0, 1], body: [0.96, 0.93, 0.85], pip: [0.08, 0.08, 0.1] },
    { pos: [1.8, 0, 1], q: [1, 0, 0, 0], body: [0.78, 0.08, 0.1], pip: [0.97, 0.95, 0.9] },
];
for (const d of dice) { d.vel = [0, 0, 0]; d.spin = [0, 0, 0]; d.slip = 0; d.rot = toMatrix(d.q); }
let quiet = 0, moving = false;

// What the dice sound like, for sounds.js: each collision, and the top speed of a die in contact with
// the felt. Both build up over steps until render.js reads and clears them, once per frame.
const AUDIBLE = 1.5;             // slower impacts are just dice resting
let impacts = [], rollSpeed = 0, time = 0;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const addScaled = (a, b, s) => { a[0] += b[0] * s; a[1] += b[1] * s; a[2] += b[2] * s; };
const random = (lo, hi) => lo + Math.random() * (hi - lo);

// Quaternion [x, y, z, w] to a column-major matrix, and that matrix times a vector.
function toMatrix([x, y, z, w]) {
    return [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w),
            2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w),
            2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)];
}
const rotate = (m, v) => [0, 1, 2].map(i => m[i] * v[0] + m[i + 3] * v[1] + m[i + 6] * v[2]);
const unrotate = (m, v) => [0, 3, 6].map(i => m[i] * v[0] + m[i + 1] * v[1] + m[i + 2] * v[2]);

// Spheres of radius ROUND along the core's edges stand in for the die's surface.
// Corners alone are exact against a plane; edge samples are needed for die against die.
const corners = [], edges = [];
const grid = [-1, -0.5, 0, 0.5, 1];
for (const x of grid) for (const y of grid) for (const z of grid) {
    const extremes = [x, y, z].filter(c => Math.abs(c) === 1).length;
    if (extremes === 3) corners.push([x * CORE, y * CORE, z * CORE]);
    if (extremes >= 2) edges.push([x * CORE, y * CORE, z * CORE]);
}

// n points toward die a; b is null for the box. c is the sample sphere's centre relative to a.
function contact(a, b, c, n, depth, surface) {
    const ra = [...c];
    addScaled(ra, n, -ROUND);
    const rb = b && sub([a.pos[0] + ra[0], a.pos[1] + ra[1], a.pos[2] + ra[2]], b.pos);
    const t1 = Math.abs(n[2]) > 0.7 ? cross(n, [1, 0, 0]) : cross(n, [0, 0, 1]);
    const len = Math.hypot(...t1);
    t1.forEach((v, i) => t1[i] = v / len);
    const axes = [n, t1, cross(n, t1)].map(dir => {
        const ta = cross(ra, dir), tb = b && cross(rb, dir);
        const k = 1 + INV_INERTIA * dot(ta, ta) + (b ? 1 + INV_INERTIA * dot(tb, tb) : 0);
        return { dir, ta, tb, mass: 1 / k, impulse: 0 };
    });
    const result = { a, b, axes, material: surface.material, friction: surface.friction, target: 0 };
    const approach = result.approach = speedAlong(result, axes[0]);
    result.target = Math.max(approach < -1.5 ? -surface.bounce * approach : 0,
                             Math.min(2, Math.max(0, depth - 0.005) * 0.15 / DT));
    return result;
}
function speedAlong({ a, b }, { dir, ta, tb }) {
    const v = dot(a.vel, dir) + dot(a.spin, ta);
    return b ? v - dot(b.vel, dir) - dot(b.spin, tb) : v;
}
function push({ a, b }, axis, total) {
    const j = total - axis.impulse;
    axis.impulse = total;
    addScaled(a.vel, axis.dir, j);
    addScaled(a.spin, axis.ta, j * INV_INERTIA);
    if (b) { addScaled(b.vel, axis.dir, -j); addScaled(b.spin, axis.tb, -j * INV_INERTIA); }
}

function findContacts() {
    const found = [];
    const planes = [
        [[0, 0, 1], 0, FLOOR],
        [[1, 0, 0], box.x, WALL], [[-1, 0, 0], box.x, WALL],
        [[0, 1, 0], box.y, WALL], [[0, -1, 0], box.y, WALL],
    ];
    for (const d of dice) for (const corner of corners) {
        const c = rotate(d.rot, corner);
        for (const [n, offset, surface] of planes) {
            const depth = ROUND - offset - dot(n, d.pos) - dot(n, c);
            if (depth > 0) found.push(contact(d, null, c, n, depth, d.slip && surface === FLOOR ? SLIPPERY : surface));
        }
    }
    if (Math.hypot(...sub(dice[0].pos, dice[1].pos)) < 2 * Math.sqrt(3)) {
        for (const [a, b] of [dice, [dice[1], dice[0]]]) for (const edge of edges) {
            const c = rotate(a.rot, edge);
            const p = unrotate(b.rot, sub([a.pos[0] + c[0], a.pos[1] + c[1], a.pos[2] + c[2]], b.pos));
            let n = p.map(v => v - Math.max(-CORE, Math.min(CORE, v)));
            let distance = Math.hypot(...n);
            if (distance >= 2 * ROUND) continue;
            if (distance > 1e-6) n = n.map(v => v / distance);
            else {               // centre is inside b's core: leave by the nearest face
                const i = [0, 1, 2].reduce((m, k) => Math.abs(p[k]) > Math.abs(p[m]) ? k : m, 0);
                n = [0, 0, 0];
                n[i] = Math.sign(p[i]);
                distance = Math.abs(p[i]) - CORE;
            }
            found.push(contact(a, b, c, rotate(b.rot, n), 2 * ROUND - distance, DIE));
        }
    }
    return found;
}

function step() {
    for (const d of dice) {
        d.vel[2] -= GRAVITY * DT;
        d.spin = d.spin.map(v => v * (1 - 0.4 * DT));
    }
    const contacts = findContacts();
    listen(contacts);
    for (let i = 0; i < ITERATIONS; i++) for (const c of contacts) {
        const [normal, ...tangents] = c.axes;
        push(c, normal, Math.max(0, normal.impulse + (c.target - speedAlong(c, normal)) * normal.mass));
        const grip = c.friction * normal.impulse;
        for (const t of tangents)
            push(c, t, Math.max(-grip, Math.min(grip, t.impulse - speedAlong(c, t) * t.mass)));
    }
    let energy = 0;
    for (const d of dice) {
        d.vel[2] = Math.min(d.vel[2], Math.sqrt(2 * GRAVITY * Math.max(0, CEILING - d.pos[2])));
        addScaled(d.pos, d.vel, DT);
        const [x, y, z, w] = d.q, [a, b, c] = d.spin, h = DT / 2;
        const q = [x + h * (a * w + b * z - c * y), y + h * (b * w + c * x - a * z),
                   z + h * (c * w + a * y - b * x), w - h * (a * x + b * y + c * z)];
        const len = Math.hypot(...q);
        d.q = q.map(v => v / len);
        d.rot = toMatrix(d.q);
        energy = Math.max(energy, dot(d.vel, d.vel) + dot(d.spin, d.spin));
    }
    quiet = energy < 0.05 ? quiet + DT : 0;
    if (quiet > 0.15) {
        const tilted = dice.filter(d => Math.abs(upAxis(d)[2]) < 0.9995);
        tilted.forEach(topple);
        if (tilted.length) quiet = 0;
        else moving = false;
    }
}

// Record the hardest hit per die and material, before the solver cancels its speed.
function listen(contacts) {
    const hardest = {};
    time += DT;
    for (const { a, material, approach } of contacts) {
        const key = material + (material === 'die' ? '' : dice.indexOf(a));
        if (-approach > (hardest[key]?.speed ?? AUDIBLE))
            hardest[key] = { die: dice.indexOf(a), material, speed: -approach, pan: a.pos[0] / box.x, time };
        if (material === 'floor') rollSpeed = Math.max(rollSpeed, Math.hypot(a.vel[0], a.vel[1]));
    }
    impacts.push(...Object.values(hardest));
}

// The die axis closest to vertical, in world space.
function upAxis(d) {
    return [0, 3, 6].map(i => d.rot.slice(i, i + 3))
        .reduce((best, axis) => Math.abs(axis[2]) > Math.abs(best[2]) ? axis : best);
}

// The number showing on top. Axes +x, +y, +z carry 1, 2, 3 and their opposites 6, 5, 4.
function topFace(d) {
    const heights = [d.rot[2], d.rot[5], d.rot[8]];
    const i = heights.reduce((m, h, k) => Math.abs(h) > Math.abs(heights[m]) ? k : m, 0);
    return heights[i] > 0 ? i + 1 : 6 - i;
}

// A die can stall balanced on an edge or leaning on a wall. Let it slide, and tip it toward flat.
// If that keeps failing it is jammed, so knock it up and toward the middle.
function topple(d) {
    const up = upAxis(d);
    d.slip++;
    addScaled(d.spin, cross(up, [0, 0, Math.sign(up[2])]), 1.5);
    if (d.slip > 2) addScaled(d.vel, [-Math.sign(d.pos[0]), -Math.sign(d.pos[1]), 2], 5);
}

// Toss both dice from above the rim on the near side of the box. Each is aimed at a spot on the far
// wall and launched at the velocity that carries it there, so both always hit it before the floor.
// They stay at least 3.6 apart on the way, too far to touch, and clear of the side walls.
function throwDice() {
    const room = box.x - 4.6;        // how far off centre the pair can aim
    const x = random(-1.5, 1.5), aim = Math.max(-room, Math.min(room, x + random(-6, 6)));
    // Seconds in the air, shared so neither die rebounds into the other. Tall boxes get a faster throw.
    const flight = Math.min(0.67, (2 * box.y - 3.2) / random(71, 90));
    dice.forEach((d, i) => {
        const side = i ? 1 : -1;
        d.pos = [x + side * 1.8, 2.2 - box.y, random(9, 11)];
        const target = [aim + side * random(1.8, 2.8), box.y - 1, random(2.5, 6)];
        const [dx, dy, dz] = sub(target, d.pos);
        d.vel = [dx / flight, dy / flight, dz / flight + GRAVITY * flight / 2];
        d.spin = [random(-56, 56), random(-56, 56), random(-56, 56)];
        // Uniformly random orientation (Shoemake).
        const u = Math.random(), s = random(0, 2 * Math.PI), t = random(0, 2 * Math.PI);
        d.q = [Math.sqrt(1 - u) * Math.sin(s), Math.sqrt(1 - u) * Math.cos(s),
               Math.sqrt(u) * Math.sin(t), Math.sqrt(u) * Math.cos(t)];
        d.rot = toMatrix(d.q);
        d.slip = 0;
    });
    wake();
}
function wake() { quiet = 0; moving = true; }

// Keep dice inside when the viewport, and so the box, changes size.
function resizeBox(x, y) {
    box.x = x;
    box.y = y;
    for (const d of dice) {
        d.pos[0] = Math.max(1 - x, Math.min(x - 1, d.pos[0]));
        d.pos[1] = Math.max(1 - y, Math.min(y - 1, d.pos[1]));
    }
    wake();
}
