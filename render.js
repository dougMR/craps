const DEPTH = 7.5;                 // box depth
const RIM = 22.5;                  // camera height above the rim
const HALF = 10;                  // half extent of the box along the shorter viewport side

const canvas = document.getElementById('scene');
const gl = canvas.getContext('webgl', { antialias: true });
let roll;                        // roll(done) throws the dice, then calls done([a, b]) once they rest
if (gl) start();
else {
    document.getElementById('error').hidden = false;
    for (const el of document.querySelectorAll('#felt, .rail')) el.hidden = true;
}

// Rounded cube: subdivide each face, then pull points onto a radius-ROUND shell.
function dieMesh(steps = 24) {
    // [normal, tangent, pips]. Opposite faces total 7; 1-2-3 run counterclockwise.
    const faces = [
        [[1, 0, 0], [0, 1, 0], 1], [[-1, 0, 0], [0, 1, 0], 6],
        [[0, 1, 0], [0, 0, 1], 2], [[0, -1, 0], [0, 0, 1], 5],
        [[0, 0, 1], [1, 0, 0], 3], [[0, 0, -1], [1, 0, 0], 4],
    ];
    const verts = [], idx = [];
    for (const [n, t, pips] of faces) {
        const b = cross(n, t), base = verts.length / 15;
        for (let j = 0; j <= steps; j++) for (let i = 0; i <= steps; i++) {
            const u = 2 * i / steps - 1, v = 2 * j / steps - 1;
            const p = n.map((c, k) => c + u * t[k] + v * b[k]);
            const inner = p.map(c => Math.max(-CORE, Math.min(CORE, c)));
            const d = sub(p, inner), len = Math.hypot(...d);
            const normal = d.map(c => c / len);
            verts.push(...inner.map((c, k) => c + normal[k] * ROUND), ...normal, ...t, ...b, u, v, pips);
            if (i < steps && j < steps) {
                const a = base + j * (steps + 1) + i, c = a + steps + 1;
                idx.push(a, a + 1, c + 1, a, c + 1, c);
            }
        }
    }
    return [verts, idx];
}

// Floor and four walls, facing inward. No top.
function boxMesh() {
    const verts = [], idx = [];
    const quad = (normal, ...points) => {
        const a = verts.length / 6;
        for (const p of points) verts.push(...p, ...normal);
        idx.push(a, a + 1, a + 2, a, a + 2, a + 3);
    };
    quad([0, 0, 1], [-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0]);
    for (const s of [-1, 1]) {
        quad([-s, 0, 0], [s, -1, 0], [s, 1, 0], [s, 1, 1], [s, -1, 1]);
        quad([0, -s, 0], [-1, s, 0], [1, s, 0], [1, s, 1], [-1, s, 1]);
    }
    return [verts, idx];
}

// Compile a program, upload its mesh, and return { use, draw, uniforms by name }.
function model(name, [verts, idx], attributes) {
    const common = `#define ROUND ${ROUND}\n` + SHADERS.common;
    const program = gl.createProgram();
    for (const [type, code] of [
        [gl.VERTEX_SHADER, common + SHADERS.project + SHADERS[name + '-vs']],
        [gl.FRAGMENT_SHADER, common + SHADERS[name + '-fs']],
    ]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, code);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
        gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));

    const vertexBuffer = gl.createBuffer(), indexBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);

    const uniforms = {};
    for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
        const key = gl.getActiveUniform(program, i).name.replace('[0]', '');
        uniforms[key] = gl.getUniformLocation(program, key);
    }
    return {
        ...uniforms,
        use() {
            gl.useProgram(program);
            gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
            gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
            attributes.forEach((attribute, i) => {
                const loc = gl.getAttribLocation(program, attribute);
                gl.enableVertexAttribArray(loc);
                gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, attributes.length * 12, i * 12);
            });
        },
        draw() { gl.drawElements(gl.TRIANGLES, idx.length, gl.UNSIGNED_SHORT, 0); },
    };
}

function start() {
    const die = model('die', dieMesh(), ['aPos', 'aNormal', 'aTangent', 'aBitangent', 'aFace']);
    const tray = model('box', boxMesh(), ['aPos', 'aNormal']);
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    gl.enable(gl.DEPTH_TEST);

    function render() {
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        for (const m of [tray, die]) {
            m.use();
            gl.uniform1f(m.uCam, RIM + DEPTH);
            gl.uniform2f(m.uScale, RIM / box.x, RIM / box.y);   // the rim lands on the viewport edge
            if (m === tray) {
                gl.uniform3f(m.uBox, box.x, box.y, DEPTH);
                gl.uniform3fv(m.uDiePos, dice.flatMap(d => d.pos));
                gl.uniformMatrix3fv(m.uDieRot, false, dice.flatMap(d => d.rot));
                m.draw();
            } else for (const d of dice) {
                gl.uniformMatrix3fv(m.uRot, false, d.rot);
                gl.uniform3fv(m.uOffset, d.pos);
                gl.uniform3fv(m.uBody, d.body);
                gl.uniform3fv(m.uPip, d.pip);
                m.draw();
            }
        }
    }

    // Runs only while the dice are moving.
    let last = 0, owed = 0, queued = false, onRest = null;
    function frame(now) {
        owed += Math.min((now - last) / 1000, 0.05);   // no jump after a hidden tab
        last = now;
        for (; owed >= DT && moving; owed -= DT) step();
        sound.play(impacts);
        sound.roll(rollSpeed);
        impacts = [];
        rollSpeed = 0;
        render();
        queued = moving;
        if (moving) requestAnimationFrame(frame);
        else if (onRest) {
            const done = onRest;
            onRest = null;
            done(dice.map(topFace));
        }
    }
    function run() {
        // Reduced motion: skip the animation and show where the dice land.
        if (still.matches) {
            for (let i = 0; i < 20 / DT && moving; i++) step();
            impacts = impacts.slice(-1);   // one soft landing sound, not every bounce at once
            rollSpeed = 0;
        }
        if (queued) return;
        queued = true;
        last = performance.now();
        owed = 0;
        requestAnimationFrame(frame);
    }

    function resize() {
        const dpr = Math.min(devicePixelRatio, 2);
        const w = canvas.clientWidth, h = canvas.clientHeight, unit = HALF / Math.min(w, h);
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        resizeBox(w * unit, h * unit);
        run();
    }
    addEventListener('resize', resize);
    roll = done => { onRest = done; throwDice(); run(); };
    resize();
}
