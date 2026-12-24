# Oh My Agent IDE mascot: art spec for an animation pack

This spec is for whoever draws the mascot, whether that's a person, an image AI, a pixel-art tool or an animation tool. A pack made to this spec loads in the app without any changes.
The character's design is up to you. The app only needs the layout, sizes and states below.

Files next to this spec:

| File | What it is |
|---|---|
| `mascot-sheet-template.svg` | Full sheet, 1024×1152. Has an `art` layer and a `guides` layer. |
| `mascot-sheet-guides.png` / `@2x` | The guides only, on a transparent background. Put it on a top layer and hide it before export. |
| `mascot-sheet-blank.png` / `@2x` | A transparent canvas at the exact sheet size. Paint on this. |
| `mascot-strip-template.svg`, `mascot-strip-guides.png` | One state as a strip, 1024×128, up to 8 frames. |
| `mascot-strip-reference-magenta.png` | The strip layout on flat #FF00FF, as a layout reference for image AIs that cannot output transparency. |
| `mascot.example.json` | A filled manifest for a pack built from these templates. |
| `mascot.schema.json` | The JSON Schema the app validates `mascot.json` against. |
| `../../assets/mascot/placeholder/` | A valid pack (box placeholder) to compare against. |

## 1. Canvas and grid

| Item | Value |
|---|---|
| Frame | **128 × 128 px** (1x). Optional @2x: 256 × 256 px, the same drawing at double resolution. |
| Sheet | **8 columns**, one **row per state**, in the order of the table in section 3. Size 1024 × 1152 (1x) or 2048 × 2304 (@2x). |
| Frame order | Left to right. Frame 1 is in column 1. Unused cells at the end of a row stay fully transparent. |
| Padding / spacing | **0**. Frames touch. Nothing may cross into the next cell. |
| Background | **Transparent** (PNG-32 RGBA, sRGB, straight alpha). No floor, no ground shadow, no backdrop. |
| Anchor (ground point) | **x = 64, y = 116** in every frame (@2x: 128, 232). This is the point between the feet, on the ground line. |
| Baseline | y = 116 (the red line in the guides). The feet touch it in every frame, except frames where the character jumps. |
| Safe box | x 8–120, y 8–116. The whole character, including ears, hair and props, stays inside it. |
| Size | Same character size in every state. Standing height is about 80–100 px of the 128 px frame. |
| Facing | **Right**. The app mirrors the art for walking left, so don't draw text, logos or numbers on the character. |
| Light | From the top left, in every state. |

The app draws a frame at 42⅔ px (S), 85⅓ px (M, default) or 128 px (L) on screen: a third, two thirds or all of the frame. It uses `sheet@2x.png` on high-DPI screens when there is one.

### Pixel art (optional)

- Set `"pixelArt": true`.
- Draw in cells of **3 × 3 px** in the 128 px frame: in each frame, columns start at x = 0 and rows at y = 2 (sheet x = 128·n, y = 128·row + 2), so the baseline y = 116 is a cell edge.
- A cell is then a whole 1, 2 or 3 CSS px at S, M and L (whole device px at 100 % and 200 % display scale). The app never smooths a pixel-art pack.
- In `sheet@2x.png` a cell is 6 × 6 px, rows starting at y = 4 of each frame.
- Use 1-cell outlines.

## 2. Colour: it must read on dark and light

The mascot sits on these backgrounds:

| Theme | Panel | Window |
|---|---|---|
| Dark | `#1E1E21` | `#131316` |
| Light | `#F7F7F9` | `#ECECF0` |

- Body fills are mid-tones, with a lightness of about 35–80 % (HSL L). Avoid large areas of pure black or pure white.
- Outline: 2 px at 1x (4 px at @2x), dark and tinted with the body hue (for example `#22252D`, not `#000`).
- A light rim of 1 px on the top or lit edge helps on dark panels.
- Saturated accents are fine on small parts (eyes, a scarf).
- Don't use the app's alert colours (red `#FF453A`, orange `#FF9F0A`) as the main body colour. The app uses them for badges next to the mascot.
- Check every state on all four backgrounds above at 85⅓ px (M).

## 3. States

| Row | State | Need | Frames | fps | Loop | Motion to draw |
|---|---|---|---|---|---|---|
| 0 | `idle` | **required** | 8 | 8 | loop | Standing, breathing (1–2 px rise), one blink. |
| 1 | `walk` | **required** for moving | 8 | 12 | loop | A walk cycle facing right, **in place**. The app moves the sprite, so the feet must not slide forward across frames. Frames 1 and 5 are contact poses. |
| 2 | `work` | recommended | 8 | 10 | loop | Busy: typing on a tiny laptop, hammering or stirring. Small motion. |
| 3 | `alert` | recommended | 6 | 10 | loop | Raises a hand or hops to get attention. A small symbol above the head is fine; no letters. |
| 4 | `cheer` | recommended | 8 | 12 | once → idle | Jump with arms up, landing back in a pose close to idle frame 1. Sparkles are fine. |
| 5 | `worried` | recommended | 6 | 8 | loop | Slumped shoulders, small shake, a sweat drop. |
| 6 | `sleep` | recommended | 6 | 4 | loop | Sitting or lying asleep, slow breathing. "Z" shapes are fine. |
| 7 | `poke` | optional | 6 | 12 | once → idle | Reaction to a click: a surprised squash, then a wobble. |
| 8 | `yawn` | optional | 6 | 8 | once → idle | Stretch and yawn (late evening). |
| 9 | `dangle` | optional | 6 | 8 | loop | Held up by the scruff: legs and hair swing. The app swings the whole sprite too and plays it up to 2.5× faster while the pointer moves fast. |
| 10 | `jump` | optional | 8 | 12 | once → idle | Side view: crouch, take off, in the air, land. The app plays it at the start of a cheer, then the cheer. Add `arc` to lift it further in code. |
| 11 | `fall` | optional | 6 | 10 | loop | Falling after a drop. The only state that may leave the ground in every frame. |
| 12 | `land` | optional | 6 | 12 | once → idle | Landing: squash, then back up to the idle pose. |

Rules for all states:

- **Loops are seamless.** The last frame leads into the first.
- **One-shots end close to `idle` frame 1**, so the switch back is invisible.
- **The ground point stays at (64, 116)** unless the character is jumping.
- **No text in any frame.**
- **A missing optional state is fine.** The app falls back:

  | State | Without it |
  |---|---|
  | `poke` | `cheer`, then nothing |
  | `cheer` | `poke`, then nothing |
  | `dangle` | `idle`, swung as a whole |
  | `fall` | `dangle`, then `idle`, moved by gravity |
  | `land` | a squash in code |
  | `jump` | the cheer starts at once |
  | others | `idle` |

- **A state the app does not know is skipped with a warning.** The rest of the pack still loads, so a pack made for a
  newer app works in an older one.

## 4. Files and names

```
<id>/                     folder name = id (lower case, digits, "-"); or <id>.zip with these files at its root
  mascot.json             required
  sheet.png               1024 × 128·rows, all states (1024×1152 for rows 0–8; or per-state files below)
  sheet@2x.png            optional, exactly double
  idle.png  walk.png …    per-state strip instead of a sheet row: 128·frames × 128, frames left to right
  alert.webp              an animated WebP / APNG / GIF for one state also works
  cheer.json              a Lottie animation for one state also works (no expressions)
  sounds/cheer.ogg        optional; sounds are off by default in the app
  preview.png             optional 128×128 thumbnail (idle frame 1 is used when missing)
  LICENSE.txt             required: the licence of every file in the pack
```

## 5. mascot.json

```json
{
  "schema": 1,
  "id": "pebble",
  "name": "Pebble",
  "author": "Your name",
  "license": "CC0-1.0",
  "source": "https://example.com/where-it-came-from",
  "frame": { "w": 128, "h": 128 },
  "anchor": { "x": 64, "y": 116 },
  "facing": "right",
  "pixelArt": false,
  "sheet": "sheet.png",
  "sheet2x": "sheet@2x.png",
  "states": {
    "idle":    { "row": 0, "frames": 8, "fps": 8,  "loop": true },
    "walk":    { "row": 1, "frames": 8, "fps": 12, "loop": true, "speed": 28 },
    "work":    { "row": 2, "frames": 8, "fps": 10, "loop": true },
    "alert":   { "row": 3, "frames": 6, "fps": 10, "loop": true },
    "cheer":   { "row": 4, "frames": 8, "fps": 12, "loop": false, "then": "idle" },
    "worried": { "row": 5, "frames": 6, "fps": 8,  "loop": true },
    "sleep":   { "row": 6, "frames": 6, "fps": 4,  "loop": true },
    "poke":    { "row": 7, "frames": 6, "fps": 12, "loop": false, "then": "idle" },
    "yawn":    { "row": 8, "frames": 6, "fps": 8,  "loop": false, "then": "idle" },
    "dangle":  { "row": 9, "frames": 6, "fps": 8,  "loop": true },
    "jump":    { "row": 10, "frames": 8, "fps": 12, "loop": false, "arc": { "from": 2, "to": 6, "height": 24 } }
  },
  "sounds": {}
}
```

How states point at their art:

- **Sheet row:** `{ "row": n, "frames": k }` reads row n of `sheet`.
- **Strip PNG:** `{ "file": "walk.png", "frames": 8 }`.
- **Animated image:** `{ "file": "alert.webp" }`. The frames and timing come from the file. `fps` is ignored.
  The app keeps at most 32 frames, spread evenly over the run, and plays them at an even rate. Draw each frame at
  the pack's frame size.
- **Lottie:** `{ "lottie": "cheer.json" }`. The file states `w`, `h`, `fr`, `ip` and `op`, and runs 10 s or less.
  No expressions and no files outside the JSON (embed images as `data:` URLs). The app draws at most 32 frames at the
  pack's frame size and plays them like an animated image.

A pack may mix these sources.

Other fields:

- `speed` (walk only) is the ground speed in 1x frame pixels per second. Match it to the stride so the feet don't skate.
- `arc` (jump only) lifts the whole sprite on a curve while it plays:
  `{ "from": 2, "to": 6, "height": 24 }` rises from frame 2, peaks halfway and is back down at frame 6, at most
  `height` 1x frame pixels up (0–128). `to` is at most `frames`.

## 6. Prompt templates (copy, fill the `{…}` parts)

### 6.1 Character reference (run once, keep the result as the reference for every state)

```
Design a small original mascot character for a desktop developer tool: {CHARACTER: e.g. "a round pebble-shaped robot with
short legs, two dot eyes and a tiny antenna"}. Full body, standing, facing right in a 3/4 side view, centered.
Style: {STYLE: e.g. "clean flat vector, soft shading" | "16-bit pixel art"}. Mid-tone body colors, a 2 px dark outline
tinted with the body color, light from the top left, a thin light rim on the lit edge. Must read on both a near-black
(#1E1E21) and a near-white (#F7F7F9) background. No text, no logo, no background, no floor, no shadow.
Transparent background (if not possible: flat pure #FF00FF background and no #FF00FF anywhere on the character).
Not based on any existing character, brand or franchise.
```

### 6.2 One state as a strip (run per state, attach the reference image and `mascot-strip-reference-magenta.png`)

```
Using the attached character reference, draw a {FRAMES}-frame animation sprite strip of the same character:
{STATE_MOTION}.
Layout: one horizontal row of {FRAMES} frames, each exactly 128x128 px, no gaps, no padding, frame 1 at the left;
total image {128*FRAMES}x128 px (if the tool needs a wider canvas, use 1024x128 and leave the cells after frame {FRAMES}
empty). In every frame the character faces right, stands with the point between its feet at x=64, y=116 of the frame
(feet on the same ground line in every frame, except jump frames), fits inside x 8-120 and y 8-116, and keeps the same
size, proportions, colors and outline as the reference. {LOOP_RULE}
Transparent background (or flat pure #FF00FF), no floor, no shadow, no text, no frame borders, no guide lines.
```

Fill the state's values from this table:

| State | `{FRAMES}` | `{STATE_MOTION}` | `{LOOP_RULE}` |
|---|---|---|---|
| idle | 8 | standing idle, gentle breathing (rises 1-2 px), one blink in frames 5-6 | Seamless loop: frame 8 leads into frame 1. |
| walk | 8 | walk cycle facing right, walking in place (no forward travel), contact poses in frames 1 and 5 | Seamless loop: frame 8 leads into frame 1. |
| work | 8 | busy working: typing on a tiny laptop held in its hands, small motion | Seamless loop: frame 8 leads into frame 1. |
| alert | 6 | getting attention: raises one hand and waves, small hop; a small round symbol above the head is allowed, no letters | Seamless loop: frame 6 leads into frame 1. |
| cheer | 8 | celebrating: crouch, jump with both arms up, small sparkles, land | One-shot: frame 8 is close to the idle pose. |
| worried | 6 | worried: slumped shoulders, small nervous shake, one sweat drop | Seamless loop: frame 6 leads into frame 1. |
| sleep | 6 | asleep sitting down, slow breathing, small "Z" shapes rising | Seamless loop: frame 6 leads into frame 1. |
| poke | 6 | reaction to being poked: surprised squash, then a wobble back to standing | One-shot: frame 6 is close to the idle pose. |
| yawn | 6 | stretches both arms and yawns | One-shot: frame 6 is close to the idle pose. |
| dangle | 6 | held up from above by the back of the collar, legs and hair swinging | Seamless loop: frame 6 leads into frame 1. |
| jump | 8 | side view facing right: crouch, take off, high in the air, land, stand | One-shot: frames 1 and 8 on the ground. |
| fall | 6 | falling, arms and hair blown up | Seamless loop: frame 6 leads into frame 1. |
| land | 6 | lands with a squash, then stands back up | One-shot: frame 6 is close to the idle pose. |

### 6.3 Pixel-art variant

Replace the layout line of 6.2 with:

```
each frame exactly 128x128 px, drawn in 3x3 px cells (columns from x=0, rows from y=2), 1-cell outline,
limited palette of at most 16 colors, no anti-aliasing, ground point at x=64, y=116
```

Then set `"pixelArt": true` with frame 128 and anchor (64, 116).

### 6.4 Video or animation tools

1. Generate a 1–2 s clip of the state on a flat #FF00FF background, with the camera fixed and the character facing right.
2. Export it at 12 fps and pick the frames that loop.
3. Key out the background and scale the frames to 128 px, keeping the ground point at (64, 116).
4. Lay the frames out with `mascot-strip-guides.png`.

### 6.5 After generation

- Remove the magenta background with a hard edge, with no fringe left.
- Delete any guide lines.
- Line the frames up on the ground point. Paste them onto `mascot-sheet-blank.png` with the guides layer on top, then hide the guides.

## 7. Validator checklist

The app checks these items on import and names the item when one fails (A = automatic, M = check by eye):

1. **A:** `mascot.json` is valid JSON and matches `mascot.schema.json` (`schema` 1, `id` pattern, `license` present).
2. **A:** Every file the manifest names exists inside the pack. Paths are relative, with no `..` and no absolute paths. The pack is at most 20 MB and holds at most 200 files.
3. **A:** `states.idle` exists. Without `walk`, the mascot does not move.
4. **A:** The sheet is a whole number of cells: `frame.w × 8` wide (at least `frame.w × frames` of its longest row) and `frame.h × rows` high. A strip is one cell high and `frame.w × frames` wide (at most 32 frames). An @2x file is exactly double.
5. **A:** The images are PNG-32 with an alpha channel. Each image is at most 4096 px per side.
6. **A:** No frame of a used row is fully empty. Cells after `frames` in a row are fully transparent (a warning).
7. **A:** In each state, the lowest painted row of its frames is within 2 px of `anchor.y` (jump frames may float; `fall` may float in all of them). A warning is given, not an error.
8. **A:** Nothing touches the cell edge: the outer 2 px of every cell are transparent (a warning).
9. **A:** `fps` is 1–30, `frames` is 1–32, `then` names a looping state (a missing one falls back to `idle`), `speed` is used only on `walk` and `arc` only on `jump`. An unknown state is a warning.
10. **A:** Animated WebP, APNG and GIF decode, with a total length of 10 s or less. Lottie JSON has no expressions (`x` fields) and no external assets.
11. **A:** Sounds are ogg, mp3 or wav, each 2 s or less and 200 KB or less. The app does not play them yet.
12. **M:** The character is the same size, colour and outline in every state.
13. **M:** The character reads on `#1E1E21`, `#131316`, `#F7F7F9` and `#ECECF0` at 85⅓ px (M).
14. **M:** The walk feet don't skate at the given `speed`, and loops don't jump at the seam.
15. **M:** No text or logos, and the character is not someone else's.
16. **M:** You may use every file under the licence named in `LICENSE.txt`.
