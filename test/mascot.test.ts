import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { LOTTIE_MAX_FR, ANIM_MAX_SIDE, animPrecheck, animatedFiles, checkLottie, checkManifest, cleanMascotSettings, isAnimatedFile, stripFrames, stripTiming, checkPackFiles, mascotUrl, parseMascotUrl, fallback, onceRun, dangleRate, arcKeys, MASCOT_STATES, ONCE_STATES, STATE_INFO, mascotEvents, mascotMood, moodFacts, playFps, pngInfo, safePackPath, type MoodFacts, type MoodSource } from '../src/shared/mascot';
import type { Task, Worker } from '../src/shared/types';

const base = () => ({
  schema: 1, id: 'pebble', name: 'Pebble', license: 'CC0-1.0', frame: { w: 128, h: 128 }, anchor: { x: 64, y: 116 },
  sheet: 'sheet.png', states: { idle: { row: 0, frames: 8, fps: 8 }, walk: { row: 1, frames: 8, fps: 12 }, cheer: { row: 4, frames: 8, fps: 12, loop: false } },
});
const ok = (raw: unknown) => { const r = checkManifest(raw); assert.ok(r.manifest, JSON.stringify(r.issues)); return r.manifest!; };
const codes = (raw: unknown) => checkManifest(raw).issues.map((i) => `${i.code}:${i.vars?.field ?? ''}`);

test('mascot: a valid manifest gets its defaults', () => {
  const m = ok(base());
  assert.equal(m.facing, 'right');
  assert.equal(m.pixelArt, false);
  assert.equal(m.states.idle!.loop, true);
  assert.equal(m.states.cheer!.loop, false);
  assert.equal(m.states.cheer!.then, 'idle');
  assert.equal(m.states.walk!.speed, 28);
  assert.equal(m.author, '');
});

test('mascot: the shipped example passes', () => {
  for (const f of ['docs/mascot/mascot.example.json']) ok(JSON.parse(fs.readFileSync(f, 'utf8')));
});

test('mascot: missing fields are named', () => {
  const r = base() as Record<string, unknown>;
  delete r.license; delete r.anchor;
  assert.deepEqual(codes(r), ['field:license', 'field:anchor']);
  assert.deepEqual(codes({ ...base(), states: { walk: { row: 1, frames: 8 } } }), ['field:states.idle']);
  assert.deepEqual(codes('nope'), ['json:']);
});

test('mascot: paths may not leave the pack', () => {
  for (const p of ['../x.png', '/x.png', 'C:/x.png', 'a\\b.png', 'a/../b.png', '']) assert.equal(safePackPath(p), false, p);
  assert.equal(safePackPath('strips/idle.png'), true);
  assert.deepEqual(codes({ ...base(), sheet: '../sheet.png' }).slice(0, 1), ['path:sheet']);
  assert.deepEqual(codes({ ...base(), states: { idle: { file: '../idle.png' } } }), ['path:states.idle.file']);
});

test('mascot: out-of-range values and bad state shapes are refused', () => {
  assert.deepEqual(codes({ ...base(), states: { idle: { row: 0, frames: 8, fps: 60 } } }), ['value:states.idle.fps']);
  assert.deepEqual(codes({ ...base(), states: { idle: { row: 0, file: 'a.png', frames: 2 } } }), ['value:states.idle.row+file']);
  assert.deepEqual(codes({ ...base(), states: { idle: { row: 0 } } }), ['field:states.idle.frames']);
  assert.deepEqual(codes({ ...base(), states: { idle: { file: 'a.png', then: 'cheer' } } }), ['value:states.idle.then']);
  assert.deepEqual(codes({ ...base(), id: 'Has Space' }), ['value:id']);
  assert.deepEqual(codes({ ...base(), anchor: { x: 200, y: 116 } }), ['value:anchor']);
  assert.deepEqual(codes({ ...base(), sheet: undefined, states: { idle: { row: 0, frames: 2 } } }), ['value:states.idle.row']);
});

test('mascot: an unknown state is a warning and skipped, so a newer pack still loads', () => {
  const r = checkManifest({ ...base(), states: { ...base().states, dance: { row: 9, frames: 4 } } });
  assert.ok(r.manifest);
  assert.deepEqual(r.issues, [{ code: 'value', file: 'mascot.json', vars: { field: 'states.dance' }, warn: true }]);
  assert.deepEqual(Object.keys(r.manifest.states), ['idle', 'walk', 'cheer']);
});

test('mascot: dangle, fall, land and jump are states a pack may add', () => {
  const m = ok({ ...base(), states: { ...base().states, dangle: { row: 9, frames: 6 }, fall: { row: 11, frames: 2 }, land: { row: 12, frames: 4 }, jump: { row: 10, frames: 8, fps: 12, arc: { from: 2, to: 6, height: 24 } } } });
  assert.equal(m.states.dangle!.loop, true);
  assert.equal(m.states.fall!.loop, true);
  assert.equal(m.states.land!.loop, false);
  assert.equal(m.states.jump!.loop, false);
  assert.deepEqual(m.states.jump!.arc, { from: 2, to: 6, height: 24 });
});

test('mascot: an arc is only on jump, inside its frames, going forward and at most 128 px high', () => {
  const st = (s: Record<string, unknown>) => codes({ ...base(), states: { ...base().states, ...s } });
  assert.deepEqual(st({ dangle: { row: 9, frames: 6, arc: { from: 0, to: 2, height: 8 } } }), ['value:states.dangle.arc']);
  for (const arc of [{ from: 2, to: 9, height: 8 }, { from: 4, to: 4, height: 8 }, { from: 0, to: 2, height: 200 }, { from: 0, to: 2 }, { from: 0, to: 2, height: 8, x: 1 }, 'up']) {
    assert.deepEqual(st({ jump: { row: 10, frames: 8, arc } }), ['value:states.jump.arc'], JSON.stringify(arc));
  }
  // A strip's frame count comes from its width, so its arc is checked against it then.
  const m = ok({ ...base(), states: { ...base().states, jump: { file: 'jump.png', arc: { from: 1, to: 6, height: 8 } } } });
  const files = (w: number) => [{ name: 'LICENSE.txt', bytes: 1 }, { name: 'sheet.png', bytes: 1, png: { w: 1024, h: 640, alpha: true } }, { name: 'jump.png', bytes: 1, png: { w, h: 128, alpha: true } }];
  assert.deepEqual(checkPackFiles(structuredClone(m), files(768)), []);
  assert.deepEqual(checkPackFiles(structuredClone(m), files(512)).map((i) => `${i.code}:${i.vars?.field}`), ['value:states.jump.arc']);
});

test('mascot: the state table names only its own states, and one-shots never follow on', () => {
  for (const s of MASCOT_STATES) {
    for (const x of [...(STATE_INFO[s].alt ?? []), ...(STATE_INFO[s].lead ? [STATE_INFO[s].lead] : [])]) assert.ok((MASCOT_STATES as string[]).includes(x), `${s} → ${x}`);
  }
  assert.deepEqual([...ONCE_STATES], ['cheer', 'poke', 'yawn', 'land', 'jump']);
  assert.deepEqual(codes({ ...base(), states: { idle: { file: 'a.png', then: 'jump' } } }), ['value:states.idle.then']);
});

test('mascot: an unknown top-level field is only a warning', () => {
  const r = checkManifest({ ...base(), colour: 'blue' });
  assert.ok(r.manifest);
  assert.deepEqual(r.issues, [{ code: 'value', file: 'mascot.json', vars: { field: 'colour' }, warn: true }]);
});

const png = (w: number, h: number, ct = 6) => {
  const b = new Uint8Array(41);
  b.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
  new DataView(b.buffer).setUint32(16, w);
  new DataView(b.buffer).setUint32(20, h);
  b[24] = 8; b[25] = ct;
  b.set([0, 0, 0, 0, 73, 69, 78, 68], 33);
  return b;
};

test('mascot: the PNG header gives size and alpha', () => {
  assert.deepEqual(pngInfo(png(1024, 1152)), { w: 1024, h: 1152, alpha: true });
  assert.deepEqual(pngInfo(png(10, 10, 2)), { w: 10, h: 10, alpha: false });
  assert.equal(pngInfo(new Uint8Array(40)), null);
});

const files = (sheet: [number, number], extra: { name: string; bytes: number; png?: { w: number; h: number; alpha: boolean } }[] = []) =>
  [{ name: 'LICENSE.txt', bytes: 10 }, { name: 'sheet.png', bytes: 1000, png: { w: sheet[0], h: sheet[1], alpha: true } }, ...extra];

test('mascot: a sheet off the frame grid says what it should be', () => {
  const m = ok(base());
  assert.deepEqual(checkPackFiles(m, files([1024, 1152])), []);
  assert.deepEqual(checkPackFiles(m, files([1024, 1100])), [{ code: 'sheetSize', file: 'sheet.png', vars: { got: '1024×1100', want: '1024×1024', rows: 8, size: 128 } }]);
  assert.equal(checkPackFiles(m, files([512, 640]))[0]!.code, 'sheetSize');
  assert.equal(checkPackFiles(m, files([1024, 8192]))[0]!.code, 'imgSize');
});

test('mascot: missing files, licence and limits', () => {
  const m = ok({ ...base(), sheet2x: 'sheet@2x.png', states: { ...base().states, work: { file: 'work.png' } } });
  const got = checkPackFiles(m, [{ name: 'sheet.png', bytes: 21 * 1048576, png: { w: 1024, h: 640, alpha: false } }]).map((i) => `${i.code}:${i.file ?? ''}`);
  assert.deepEqual(got, ['tooBig:', 'license:LICENSE.txt', 'noAlpha:sheet.png', 'missing:sheet@2x.png', 'missing:work.png']);
});

test('mascot: a strip reads its frame count from its width', () => {
  const m = ok({ ...base(), sheet: undefined, states: { idle: { file: 'idle.png' } } });
  assert.deepEqual(checkPackFiles(m, [{ name: 'LICENSE.txt', bytes: 1 }, { name: 'idle.png', bytes: 1, png: { w: 768, h: 128, alpha: true } }]), []);
  assert.equal(m.states.idle!.frames, 6);
  const bad = checkPackFiles(m, [{ name: 'LICENSE.txt', bytes: 1 }, { name: 'idle.png', bytes: 1, png: { w: 700, h: 128, alpha: true } }]);
  assert.equal(bad[0]!.code, 'stripSize');
});

test('mascot: a missing state falls back along its chain', () => {
  const has = (list: string[]) => (s: string) => list.includes(s);
  assert.deepEqual(fallback('alert', has(['idle'])), { state: 'idle', dim: false });
  assert.deepEqual(fallback('sleep', has(['idle'])), { state: 'idle', dim: true });
  assert.deepEqual(fallback('cheer', has(['idle', 'poke'])), { state: 'poke', dim: false });
  assert.deepEqual(fallback('poke', has(['idle', 'cheer'])), { state: 'cheer', dim: false });
  assert.deepEqual(fallback('walk', has(['idle', 'walk'])), { state: 'walk', dim: false });
});

test('mascot: held and falling use the pack\'s dangle, else idle as before', () => {
  const has = (list: string[]) => (s: string) => list.includes(s);
  assert.deepEqual(fallback('dangle', has(['idle', 'dangle'])), { state: 'dangle', dim: false });
  assert.deepEqual(fallback('dangle', has(['idle'])), { state: 'idle', dim: false });
  assert.deepEqual(fallback('fall', has(['idle', 'dangle'])), { state: 'dangle', dim: false });
  assert.deepEqual(fallback('fall', has(['idle', 'fall', 'dangle'])), { state: 'fall', dim: false });
  assert.deepEqual(fallback('fall', has(['idle'])), { state: 'idle', dim: false });
  assert.deepEqual(fallback('land', has(['idle'])), { state: 'idle', dim: false });
});

test('mascot: a cheer starts with the pack\'s jump; one-shots the pack lacks do not play', () => {
  const has = (list: string[]) => (s: string) => list.includes(s);
  assert.deepEqual(onceRun('cheer', has(['idle', 'cheer', 'jump'])), ['jump', 'cheer']);
  assert.deepEqual(onceRun('cheer', has(['idle', 'cheer'])), ['cheer']);
  // A poke shown as the pack's cheer does not jump.
  assert.deepEqual(onceRun('poke', has(['idle', 'cheer', 'jump'])), ['cheer']);
  assert.deepEqual(onceRun('cheer', has(['idle', 'jump'])), []);
  assert.deepEqual(onceRun('land', has(['idle'])), []);
  assert.deepEqual(onceRun('yawn', has(['idle', 'yawn'])), ['yawn']);
});

test('mascot: the dangle loop speeds up with the pointer, up to 2.5×', () => {
  assert.equal(dangleRate(0), 1);
  assert.equal(dangleRate(-200), 1.5);
  assert.equal(dangleRate(600), 2.5);
  assert.equal(dangleRate(5000), 2.5);
});

test('mascot: the jump arc is a parabola over its frames, on the ground outside them', () => {
  const k = arcKeys({ from: 2, to: 6, height: 24 }, 8, 4);
  assert.deepEqual(k.map((f) => f.offset), [0, 0.25, 0.375, 0.5, 0.625, 0.75, 1]);
  assert.deepEqual(k.map((f) => f.lift), [0, 0, 18, 24, 18, 0, 0]);
  assert.deepEqual(arcKeys({ from: 0, to: 4, height: 8 }, 4, 2), [{ offset: 0, lift: 0 }, { offset: 0.5, lift: 8 }, { offset: 1, lift: 0 }]);
});

test('mascot: an arc past the frames an animated image decodes to lifts nothing and stays within the run', () => {
  assert.deepEqual(arcKeys({ from: 12, to: 20, height: 24 }, 10), [{ offset: 0, lift: 0 }, { offset: 1, lift: 0 }]);
  assert.ok(arcKeys({ from: 4, to: 20, height: 24 }, 10).every((f) => f.offset >= 0 && f.offset <= 1));
});

const facts = (f: Partial<MoodFacts>): MoodFacts => ({ away: false, limited: false, sleepArmed: false, idleMs: 0, night: false, running: 0, pending: 0, failing: false, ...f });

test('mascot: mood priority is sleep, alert, worried, work, idle', () => {
  assert.equal(mascotMood(facts({ away: true, pending: 2, running: 1 })), 'sleep');
  assert.equal(mascotMood(facts({ pending: 1, failing: true, running: 1 })), 'alert');
  assert.equal(mascotMood(facts({ failing: true, running: 1 })), 'worried');
  assert.equal(mascotMood(facts({ running: 1 })), 'work');
  assert.equal(mascotMood(facts({})), 'idle');
});

test('mascot: it dozes after 15 idle minutes, 5 at night, never while a Worker runs', () => {
  assert.equal(mascotMood(facts({ idleMs: 14 * 60_000 })), 'idle');
  assert.equal(mascotMood(facts({ idleMs: 15 * 60_000 })), 'sleep');
  assert.equal(mascotMood(facts({ idleMs: 5 * 60_000, night: true })), 'sleep');
  assert.equal(mascotMood(facts({ idleMs: 60 * 60_000, running: 1 })), 'work');
});

const task = (id: string, status: Task['status'], extra: Partial<Task> = {}) => ({ id, status, prState: null, finishedAt: null, updatedAt: '2026-12-17T10:00:00Z', ...extra }) as Task;
const worker = (id: string, status: Worker['status'], taskIds: string[]) => ({ id, status, taskIds }) as unknown as Worker;

test('mascot: facts come from the app state', () => {
  const now = Date.parse('2026-12-17T10:05:00Z');
  const s = {
    accounts: [{ paused: false, limitedUntil: '2026-12-17T11:00:00Z' }, { paused: true, limitedUntil: null }],
    workers: [worker('W-01', 'running', ['T-1']), worker('W-02', 'idle', ['T-2']), worker('W-03', 'archived', [])],
    tasks: [task('T-1', 'running'), task('T-2', 'failed', { finishedAt: '2026-12-17T10:01:00Z' })],
    decisions: [{ status: 'pending' }, { status: 'answered' }],
    away: { on: null }, sleep: { armed: false, until: null },
  } as unknown as MoodSource;
  const f = moodFacts(s, now, now - 1000, 0);
  assert.deepEqual({ ...f, night: false }, { away: false, limited: true, sleepArmed: false, idleMs: 1000, night: false, running: 1, pending: 1, failing: true });
  assert.equal(moodFacts(s, now, now, Date.parse('2026-12-17T10:02:00Z')).failing, false, 'seen after it failed');
  assert.equal(moodFacts(s, now + 11 * 60_000, now, 0).failing, false, 'older than 10 minutes');
});

test('mascot: done or merged cheers once, a new failure worries', () => {
  const prev = { tasks: [task('T-1', 'running'), task('T-2', 'pr_open', { prState: 'OPEN' }), task('T-3', 'running')] };
  const next = { tasks: [task('T-1', 'done'), task('T-2', 'pr_open', { prState: 'MERGED' }), task('T-3', 'failed')] };
  assert.deepEqual(mascotEvents(prev, next), ['cheer', 'worried']);
  assert.deepEqual(mascotEvents(null, next), []);
  assert.deepEqual(mascotEvents(next, next), []);
  assert.deepEqual(mascotEvents({ tasks: [task('T-3', 'running')] }, { tasks: [task('T-3', 'failed', { stopped: true } as Partial<Task>)] }), []);
});

test('mascot: Calm halves the frame rate and Still stops it', () => {
  assert.equal(playFps({ fps: 12 }, 'full'), 12);
  assert.equal(playFps({ fps: 12 }, 'calm'), 6);
  assert.equal(playFps({ fps: 12 }, 'still'), 0);
});


test('mascot: a strip read as more than 32 frames is refused', () => {
  const m = ok({ ...base(), frame: { w: 32, h: 32 }, anchor: { x: 16, y: 29 }, sheet: undefined, states: { idle: { file: 'idle.png' } } });
  const got = checkPackFiles(m, [{ name: 'LICENSE.txt', bytes: 1 }, { name: 'idle.png', bytes: 1, png: { w: 32 * 40, h: 32, alpha: true } }]);
  assert.equal(got[0]!.code, 'stripSize');
});

test('mascot: an @2x sheet must be exactly double and carry alpha', () => {
  const m = ok({ ...base(), sheet2x: 'sheet@2x.png' });
  const two = (w: number, h: number, alpha = true) => files([1024, 640], [{ name: 'sheet@2x.png', bytes: 1, png: { w, h, alpha } }]);
  assert.deepEqual(checkPackFiles(m, two(2048, 1280)), []);
  assert.deepEqual(checkPackFiles(m, two(2048, 1300)).map((i) => i.code), ['sheet2x']);
  assert.deepEqual(checkPackFiles(m, two(2048, 1280, false)).map((i) => i.code), ['noAlpha']);
});

test('mascot: a palette PNG with a tRNS chunk has alpha', () => {
  const b = new Uint8Array(53);
  b.set(png(8, 8, 3).subarray(0, 33));
  b.set([0, 0, 0, 0, 116, 82, 78, 83, 0, 0, 0, 0], 33);
  b.set([0, 0, 0, 0, 73, 69, 78, 68], 45);
  assert.equal(pngInfo(b)!.alpha, true);
  assert.equal(pngInfo(png(8, 8, 3))!.alpha, false);
});

test('mascot: a merge alone cheers', () => {
  const prev = { tasks: [task('T-2', 'done', { prState: 'OPEN' })] };
  assert.deepEqual(mascotEvents(prev, { tasks: [task('T-2', 'done', { prState: 'MERGED' })] }), ['cheer']);
});

test('mascot: a lost session worries until the mascot is clicked', () => {
  const s = { accounts: [], workers: [worker('W-01', 'error', [])], tasks: [], decisions: [], away: { on: null }, sleep: { armed: false, until: null } } as unknown as MoodSource;
  assert.equal(moodFacts(s, 1000, 1000, 0).failing, true);
  assert.equal(moodFacts(s, 1000, 1000, 500).failing, false);
});

test('mascot: the built-in pack manifest passes', () => {
  ok(JSON.parse(fs.readFileSync('assets/mascot/placeholder/mascot.json', 'utf8')));
});

test('mascot: pack URLs round-trip and never leave the pack', () => {
  assert.equal(mascotUrl('moss', 'strips/idle 1.png', 5), 'oma-mascot://moss/strips/idle%201.png?v=5');
  assert.deepEqual(parseMascotUrl('oma-mascot://moss/strips/idle%201.png?v=5'), { id: 'moss', file: 'strips/idle 1.png' });
  assert.equal(parseMascotUrl('oma-mascot://moss/a%2F..%2F..%2Fx.png'), null);
  assert.deepEqual(parseMascotUrl('oma-mascot://moss/%2E%2E/x.png'), { id: 'moss', file: 'x.png' }, 'the URL parser keeps dot segments inside');
  assert.equal(parseMascotUrl('oma-shot://moss/a.png'), null);
  assert.equal(parseMascotUrl('oma-mascot://Bad_Id/a.png'), null);
});

test('mascot: stored settings keep only values they can take', () => {
  assert.deepEqual(cleanMascotSettings({}), { mascot: false, mascotPack: 'placeholder', mascotWander: true, mascotSize: 'm', mascotMotion: 'full' });
  assert.deepEqual(cleanMascotSettings({ mascot: true, mascotPack: 'moss', mascotWander: false, mascotSize: 'l', mascotMotion: 'still' }), { mascot: true, mascotPack: 'moss', mascotWander: false, mascotSize: 'l', mascotMotion: 'still' });
  assert.deepEqual(cleanMascotSettings({ mascot: 'yes', mascotPack: '../x', mascotWander: 1, mascotSize: 'xl', mascotMotion: 3 }), { mascot: false, mascotPack: 'placeholder', mascotWander: true, mascotSize: 'm', mascotMotion: 'full' });
});

test('mascot: WebP, APNG and GIF state files are decoded; a PNG is a strip', () => {
  assert.equal(isAnimatedFile('alert.webp'), true);
  assert.equal(isAnimatedFile('a/b.GIF'), true);
  assert.equal(isAnimatedFile('x.apng'), true);
  assert.equal(isAnimatedFile('walk.png'), false);
  const m = ok({ ...base(), states: { ...base().states, alert: { file: 'alert.webp' }, work: { file: 'alert.webp' }, poke: { file: 'poke.png', frames: 4 } } });
  assert.deepEqual(animatedFiles(m), ['alert.webp']);
});

test('mascot: a long animation keeps 32 frames spread over its run', () => {
  assert.deepEqual(stripFrames(3), [0, 1, 2]);
  const kept = stripFrames(96);
  assert.equal(kept.length, 32);
  assert.deepEqual(kept.slice(0, 3), [0, 3, 6]);
  assert.equal(kept[31], 93);
});

test('mascot: the strip runs as long as the file, and more than 10 s or no frames stops the import', () => {
  assert.deepEqual(stripTiming([100, 100, 100, 100], 4), { fps: 10, issue: null });
  // 0 ms frames play at 100 ms, as browsers do.
  assert.deepEqual(stripTiming([0, 0], 2), { fps: 10, issue: null });
  // 96 frames of 50 ms kept as 32: the same 4.8 s.
  assert.deepEqual(stripTiming(Array(96).fill(50), 32), { fps: 6.67, issue: null });
  assert.deepEqual(stripTiming([6000, 6000], 2), { fps: 0, issue: 'long' });
  assert.deepEqual(stripTiming([], 0), { fps: 0, issue: 'decode' });
});

test('mascot: animPrecheck stops a too large frame or too many frames before decoding', () => {
  assert.equal(animPrecheck(10, 256, 256), null);
  assert.deepEqual(animPrecheck(10, 2000, 256), { code: 'imgSize', vars: { got: '2000×256', max: ANIM_MAX_SIDE } });
  assert.equal(animPrecheck(909, 64, 64), null);
  assert.deepEqual(animPrecheck(910, 64, 64), { code: 'long' });
});

const lottie = (extra: Record<string, unknown> = {}) => ({ v: '5.7.0', w: 128, h: 128, fr: 30, ip: 0, op: 60, layers: [{ ty: 4, ks: { o: { a: 0, k: 100 } } }], assets: [], ...extra });

test('mascot: a Lottie file gives its frames and rate', () => {
  assert.deepEqual(checkLottie(lottie(), 'cheer.json'), { frames: 60, fr: 30, issues: [] });
  // An image inlined as a data: URL is fine.
  assert.deepEqual(checkLottie(lottie({ assets: [{ id: 'i', e: 1, p: 'data:image/png;base64,AA==' }] }), 'c.json').issues, []);
});

test('mascot: Lottie frames are whole frames from ip, at a sane rate and depth', () => {
  const code = (raw: unknown) => checkLottie(raw, 'c.json').issues.map((i) => i.code);
  assert.equal(checkLottie(lottie({ ip: 5, op: 12.6 }), 'c.json').frames, 7);
  assert.deepEqual(code(lottie({ ip: 0, op: 0.4 })), ['decode']);
  assert.deepEqual(code(lottie({ w: 0 })), ['decode']);
  assert.deepEqual(code(lottie({ fr: LOTTIE_MAX_FR + 1, op: 100 })), ['decode']);
  assert.deepEqual(code(lottie({ fr: 1e8, op: 1e9 })), ['decode']);
  let deep: unknown = { k: 1 };
  for (let n = 0; n < 70; n++) deep = { k: [deep] };
  assert.deepEqual(code(lottie({ layers: [deep] })), ['decode']);
});

test('mascot: Lottie with expressions, outside files, no range or over 10 s is refused', () => {
  const code = (raw: unknown) => checkLottie(raw, 'c.json').issues.map((i) => i.code);
  assert.deepEqual(code(lottie({ layers: [{ ty: 4, ks: { o: { a: 0, k: 100, x: 'var $bm_rt = time;' } } }] })), ['lottieExpr']);
  assert.deepEqual(code(lottie({ assets: [{ id: 'i', u: 'images/', p: 'img_0.png' }] })), ['lottieAsset']);
  assert.deepEqual(code(lottie({ fonts: { list: [{ fName: 'A', fPath: 'https://example.com/a.css' }] } })), ['lottieAsset']);
  assert.deepEqual(code(lottie({ op: 0 })), ['decode']);
  assert.deepEqual(code('nope'), ['decode']);
  assert.deepEqual(code(lottie({ op: 330 })), ['long']);
});

test('mascot: Lottie files are cut into strips too', () => {
  const m = ok({ ...base(), states: { ...base().states, cheer: { lottie: 'cheer.json', loop: false } } });
  assert.deepEqual(animatedFiles(m), ['cheer.json']);
});
