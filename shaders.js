// GLSL for the two programs: the dice and the box. render.js prepends `common` and ROUND.
const SHADERS = {
    // Shared by both programs. The camera looks straight down -z from (0, 0, uCam).
    'common': `
precision highp float;
uniform float uCam;
const vec3 LIGHT = vec3(-0.371, 0.464, 0.804);
`,

    'project': `
uniform vec2 uScale;
vec4 project(vec3 p) {
    const float NEAR = 1.0, FAR = 40.0;
    float d = uCam - p.z;
    return vec4(p.xy * uScale, (d * (FAR + NEAR) - 2.0 * FAR * NEAR) / (FAR - NEAR), d);
}
`,

    'die-vs': `
attribute vec3 aPos, aNormal, aTangent, aBitangent;
attribute vec3 aFace;            // xy = face coords in -1..1, z = pip count
uniform mat3 uRot;
uniform vec3 uOffset;
varying vec3 vWorld, vNormal, vTangent, vBitangent, vFace;

void main() {
    vWorld = uRot * aPos + uOffset;
    vNormal = uRot * aNormal;
    vTangent = uRot * aTangent;
    vBitangent = uRot * aBitangent;
    vFace = aFace;
    gl_Position = project(vWorld);
}
`,

    'die-fs': `
uniform vec3 uBody, uPip;
varying vec3 vWorld, vNormal, vTangent, vBitangent, vFace;
const float R = 0.19;            // pip radius
const float S = 0.5;             // pip spacing from face centre

// Offset from the nearest pip centre for a face showing n pips.
vec2 nearest(vec2 a, vec2 b) { return dot(a, a) < dot(b, b) ? a : b; }
vec2 pipOffset(vec2 p, float n) {
    vec2 o = vec2(9.0);
    if (mod(n, 2.0) > 0.5) o = p;
    if (n > 1.5) o = nearest(o, nearest(p - vec2(S, S), p + vec2(S, S)));
    if (n > 3.5) o = nearest(o, nearest(p - vec2(S, -S), p + vec2(S, -S)));
    if (n > 5.5) o = nearest(o, nearest(p - vec2(S, 0), p + vec2(S, 0)));
    return o;
}

void main() {
    vec2 o = pipOffset(vFace.xy, floor(vFace.z + 0.5));
    float pip = 1.0 - smoothstep(R - 0.02, R + 0.02, length(o));

    // Tilt normals toward the pip centre so pips read as drilled dimples.
    vec3 n = normalize(vNormal);
    n = normalize(n - pip * 0.7 * (vTangent * o.x + vBitangent * o.y) / R);

    vec3 v = normalize(vec3(0.0, 0.0, uCam) - vWorld);
    float diffuse = max(dot(n, LIGHT), 0.0);
    float spec = pow(max(dot(n, normalize(LIGHT + v)), 0.0), 60.0);
    vec3 color = mix(uBody, uPip, pip) * (0.35 + 0.7 * diffuse) + 0.3 * spec;
    gl_FragColor = vec4(color, 1.0);
}
`,

    'box-vs': `
attribute vec3 aPos, aNormal;    // unit box: xy in -1..1, z in 0..1
uniform vec3 uBox;               // half width, half height, depth
varying vec3 vWorld, vNormal;

void main() {
    vWorld = aPos * uBox;
    vNormal = aNormal;
    gl_Position = project(vWorld);
}
`,

    'box-fs': `
uniform vec3 uBox;
uniform vec3 uDiePos[2];
uniform mat3 uDieRot[2];
varying vec3 vWorld, vNormal;

float dieDistance(vec3 p, vec3 pos, mat3 rot) {
    vec3 q = abs((p - pos) * rot) - (1.0 - ROUND);
    return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - ROUND;
}
float diceDistance(vec3 p) {
    return min(dieDistance(p, uDiePos[0], uDieRot[0]), dieDistance(p, uDiePos[1], uDieRot[1]));
}
// March toward the light; near misses darken too, giving a penumbra.
float shadow(vec3 p) {
    float lit = 1.0, t = 0.04;
    for (int i = 0; i < 28; i++) {
        float d = diceDistance(p + LIGHT * t);
        lit = min(lit, 9.0 * d / t);
        t += clamp(d, 0.05, 1.5);
        if (lit < 0.01 || t > 12.0) break;
    }
    return clamp(lit, 0.0, 1.0);
}

void main() {
    vec3 n = normalize(vNormal);
    bool isFloor = n.z > 0.5;

    // Darken the seams, and the surface right around each die.
    vec3 gap = vec3(uBox.xy - abs(vWorld.xy), vWorld.z) + abs(n) * 9.0;
    float seam = min(gap.x, min(gap.y, gap.z));
    float ao = mix(isFloor ? 0.75 : 0.6, 1.0, smoothstep(0.0, 1.6, seam));
    ao *= mix(0.65, 1.0, smoothstep(0.0, 0.7, diceDistance(vWorld)));
    float lit = shadow(vWorld + n * 0.01);

    // The felt is HTML behind the canvas, so the floor only lays shade over it.
    if (isFloor) {
        float shade = ao * mix(0.43, 1.0, lit);
        gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0 - shade);
        return;
    }

    // Rubber pyramids line the lower wall, under a wooden rail.
    vec3 along = vec3(abs(n.y), abs(n.x), 0.0);
    float rubber = 1.0 - smoothstep(4.45, 4.55, vWorld.z);
    vec2 cell = fract(vec2(dot(vWorld, along), vWorld.z) / 1.125) - 0.5;
    vec3 slope = abs(cell.x) > abs(cell.y) ? along * sign(cell.x) : vec3(0.0, 0.0, sign(cell.y));
    n = normalize(n + 0.45 * rubber * slope);
    vec3 base = mix(vec3(0.50, 0.29, 0.15), vec3(0.10, 0.30, 0.22), rubber);
    gl_FragColor = vec4(base * ao * (0.45 + 0.75 * max(dot(n, LIGHT), 0.0) * lit), 1.0);
}
`,
};
