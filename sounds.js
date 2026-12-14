// Dice sounds, synthesized with Web Audio: no files to load.
// physics.js reports the impacts; render.js passes them on once per frame.
const sound = (() => {
    // A hit is a few low pulses, [Hz, fade seconds, level], that die within a cycle or two. Longer
    // fades ring like a wood block or a can; noise instead of pulses sounds like a snare drum.
    // attack: seconds to reach full level; felt and rubber cushion a hit, plastic on plastic does not.
    // texture: level of a trace of soft noise. muffle: low-pass Hz for the softest and hardest hits.
    const MATERIALS = {
        floor: { volume: 1.0, attack: 0.0016, texture: 0.05, muffle: [480, 1300],
                 pulses: [[115, 0.018, 0.7], [225, 0.010, 1.1], [410, 0.005, 1.1], [760, 0.002, 0.5]] },
        wall: { volume: 0.9, attack: 0.003, texture: 0.04, muffle: [360, 900],
                pulses: [[95, 0.024, 0.8], [185, 0.013, 1.1], [330, 0.006, 0.9]] },
        die: { volume: 0.8, attack: 0.00015, texture: 0.02, muffle: [2600, 7500],
               pulses: [[420, 0.0036, 0.8], [1150, 0.0016, 1.0], [2300, 0.0009, 0.8], [3800, 0.0005, 0.4]] },
    };
    // Keep some energy in 200-450 Hz: laptop speakers reproduce little below that.
    const VOLUME = 1.5;
    const FULL_SPEED = 27;           // impact speed that plays at full volume
    const REPEAT = 0.06;             // seconds in which a weaker hit by the same die is masked
    const VARIANTS = 8;              // recordings per material, so repeats are not identical

    let ctx, master, rumble, muted = false;
    const recordings = {}, lastHit = {};

    // Browsers only allow audio to start from a user gesture, so call this from a click.
    function unlock() {
        if (!window.AudioContext) return;
        if (!ctx) build(new AudioContext());
        if (ctx.state !== 'running') ctx.resume();
    }

    // A context can claim to be running while its clock waits at 0 for the audio device. Anything
    // scheduled then would pile up and play as one burst, so stay silent until the clock moves.
    const awake = () => ctx && ctx.state === 'running' && ctx.currentTime > 0;

    function build(context) {
        ctx = context;
        master = ctx.createGain();
        master.gain.value = muted ? 0 : VOLUME;
        master.connect(ctx.createDynamicsCompressor()).connect(ctx.destination);
        recordAll();

        // A looping low rumble for dice moving over felt; silent until roll() raises it.
        const loop = ctx.createBufferSource(), filter = ctx.createBiquadFilter();
        loop.buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
        const samples = loop.buffer.getChannelData(0);
        for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
        loop.loop = true;
        filter.type = 'lowpass';
        filter.frequency.value = 200;
        rumble = ctx.createGain();
        rumble.gain.value = 0;
        loop.connect(filter).connect(rumble).connect(master);
        loop.start();
    }

    function recordAll() {
        for (const name in MATERIALS)
            recordings[name] = Array.from({ length: VARIANTS }, () => record(MATERIALS[name]));
    }

    // Compute one full-strength hit.
    function record({ attack, texture, pulses }) {
        const rate = ctx.sampleRate, buffer = ctx.createBuffer(1, Math.ceil(rate * 0.25), rate);
        const data = buffer.getChannelData(0);
        for (const [frequency, fade, level] of pulses) {
            const f = frequency * (0.88 + Math.random() * 0.24);
            let phase = 0;
            for (let i = 0; i < data.length; i++) {
                const t = i / rate;
                data[i] += level * Math.sin(phase) * Math.exp(-t / fade);
                // Starting sharp and sinking to f reads as a thump, not as a note.
                phase += 2 * Math.PI * f * (1 + 0.6 * Math.exp(-t / fade * 2)) / rate;
            }
        }
        let soft = 0, peak = 0;
        for (let i = 0; i < data.length; i++) {
            const t = i / rate;
            soft += 0.08 * (Math.random() * 2 - 1 - soft);
            data[i] = (data[i] + texture * 5 * soft * Math.exp(-t / 0.012)) * (1 - Math.exp(-t / attack));
            peak = Math.max(peak, Math.abs(data[i]));
        }
        for (let i = 0; i < data.length; i++) data[i] /= peak;
        return buffer;
    }

    function hit({ material, speed, pan }, when) {
        const { volume, muffle: [soft, hard] } = MATERIALS[material];
        const force = Math.min(1, speed / FULL_SPEED);
        const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter();
        const gain = ctx.createGain(), panner = ctx.createStereoPanner();
        source.buffer = recordings[material][Math.floor(Math.random() * VARIANTS)];
        filter.type = 'lowpass';
        filter.frequency.value = soft + (hard - soft) * force;
        filter.Q.value = 0;
        gain.gain.value = volume * force ** 1.2;
        panner.pan.value = pan * 0.6;
        source.connect(filter).connect(gain).connect(panner).connect(master);
        source.start(when);
    }

    // impacts: [{ die, material, speed, pan, time }], in order. time is simulation seconds.
    function play(impacts) {
        if (!awake()) return;
        for (const impact of impacts) {
            const key = impact.material + impact.die, last = lastHit[key];
            if (last && impact.time - last.time < REPEAT && impact.speed < 2 * last.speed) continue;
            lastHit[key] = impact;
            hit(impact, ctx.currentTime + impact.time - impacts[0].time);
        }
    }

    // speed: how fast the dice are moving across the felt. Fades out by itself if updates stop.
    function roll(speed) {
        if (!awake()) return;
        const now = ctx.currentTime;
        rumble.gain.cancelScheduledValues(now);
        rumble.gain.setTargetAtTime(0.35 * Math.min(1, speed / 12), now, 0.025);
        rumble.gain.setTargetAtTime(0, now + 0.1, 0.04);
    }

    function setMuted(value) {
        muted = value;
        if (ctx) master.gain.value = muted ? 0 : VOLUME;
    }

    // MATERIALS and recordAll are for tune.html, which edits the sounds live.
    return { unlock, play, roll, setMuted, MATERIALS, recordAll };
})();
