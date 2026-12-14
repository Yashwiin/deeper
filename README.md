# Deeper

*There is no down. Only deeper.*

A single-page, scroll-driven, real-time WebGL experience about the Mandelbrot set.
It opens with an eight-chapter story, *Can this be a coincidence?*: one tiny equation,
z → z² + c, and inside it i, Julia's sets, Mandelbrot's plot, an atlas of worlds,
Feigenbaum's 4.669, Dave Boll's π and the Fibonacci bulbs, each claim proved live on
screen. Then scrolling becomes zooming: the page falls from the whole set through
Seahorse Valley, a Misiurewicz spiral and a period-36 satellite to a period-1188
minibrot at 10^31.4, then cross-fades back to the whole set at matching scale and
orientation so the journey loops without a seam. Everything on screen, including the
text, is rendered in WebGL; a hidden semantic HTML layer carries the content for
screen readers and search engines.

## Stack

- Three.js + custom GLSL (fullscreen-quad fractal shaders, temporal resolve, post FX)
- Svelte 5 as a thin shell, Vite 6, vanilla JavaScript
- GSAP ScrollTrigger for the master scroll timeline, GSAP for UI motion
- A Web Worker with BigInt fixed-point arithmetic for high-precision reference orbits
- Web Audio for a generated ambient drone (no audio files)

## Run, build, deploy

```powershell
npm install
npm run dev        # http://localhost:5173
npm run build      # static site in dist/
npm run preview    # serve the production build locally
npm run verify     # CPU check of the perturbation maths and of every number the story shows
npm run path       # regenerate src/data/landmarks.js (camera path + iteration budgets)
```

`dist/` is fully static (relative asset paths, no server logic) and can be uploaded
to any CDN or static host: Netlify, Vercel, GitHub Pages, S3 + CloudFront, nginx.
The worker and the shaders are bundled by Vite; nothing is fetched at runtime.

The site is hosted on Cloudflare Pages as the project `deeper` (production branch
`main`, live at https://deeper-50q.pages.dev) from the repository
https://github.com/Yashwiin/deeper. To publish a new build by direct upload:

```
npm run build
npx wrangler pages deploy dist --project-name deeper --branch main
```

`wrangler login` once beforehand. To deploy automatically on every push instead,
connect the Pages project to the GitHub repository in the Cloudflare dashboard
(Workers & Pages, the project, Settings, Builds) with build command `npm run build`
and output directory `dist`; `.node-version` pins Node 22 for that build.

Query flags for testing: `?motion=full` or `?motion=reduced` overrides the
`prefers-reduced-motion` media query (reduced motion replaces the continuous zoom with
cross-fades between landmarks, holds fixed framings in the story chapters instead of
travelling, and drops the intro animation and text scrambles).

## Project layout

```
src/
  App.svelte                  shell: canvas, scroll space, preloader, semantic HTML (chapters included), a11y buttons
  engine/
    Experience.js             the whole experience: sections, cameras, input, HUD, labels, audio
    Renderer.js               passes: fractal (float / double-float / perturbation), resolve, bloom, post
    Camera.js                 BigInt anchor + double offset + zoom exponent + rotation; URL hash
    Quality.js                adaptive resolution / iteration scale, GPU work budget (timer queries)
    shaders.js                GLSL loader (shared common.glsl injection, GLSL3 output)
    precision/
      bigfixed.js             arbitrary-precision fixed point, reference orbits, decimal I/O
      reference.worker.js     computes reference orbits off the main thread
      ReferenceOrbits.js      worker manager, cache, RG32F orbit textures
  shaders/
    common.glsl               palette, smooth colouring, distance-estimate lighting
    mandel_float.frag         level 1: float32 (cardioid/bulb skip, periodicity check)
    mandel_dd.frag            level 2: emulated double (two-float) arithmetic
    mandel_perturb.frag       level 3: perturbation with rebasing and periodic references
    julia.frag, resolve.frag, bright.frag, blur.frag, post.frag, text.*, quad.vert
  story/
    Story.js                  the chapters: cameras, live visuals, interactions, timeline
    maths.js                  Feigenbaum points, Boll's counter, bulbs, sunflower, limb junctions
  scroll/Path.js              evaluates the camera path at a scroll progress
  explore/Controls.js         pointer, wheel, touch, keyboard normalisation
  ui/                         runtime SDF font atlas, instanced text layer, line overlay
  audio/Drone.js              the ambience: drone voices, reverb, singing-bowl strikes
  data/chapters.js            the story: years, headlines, texts, timeline marks, scroll weights
  data/landmarks.js           GENERATED camera path (edit, or regenerate with npm run path)
  data/copy.js                remaining site copy, section titles, footer links
tools/
  find-path.mjs               finds the Misiurewicz point, satellite and minibrot; writes landmarks.js
  verify-maths.mjs            CPU verification of the maths
```

## The 3D view

The fractal is still computed as a flat image (that is what keeps the precision ladder
exact), but `src/engine/View.js` looks at that image as a plane in space through a
perspective camera that orbits the centre of the view: scrolling the Descent tilts it
by 9 to 21 degrees and swings it around the plane, the story chapters each take their
own angle, the mouse leans the camera in Explore, and it keeps drifting slowly while
you rest. The post shader walks the view ray through the iteration-count height field
(parallax relief), so the set stands as a dark plateau above its filaments, and where
the plane is empty a starfield and nebula haze on the sky sphere show through, moving
at their own parallax. The image is rendered 1.3 times larger than the screen so a
tilted view never looks past its edge. The same camera maths runs in JavaScript for
every overlay, label and pointer, so lines stay glued to the fractal at any angle.
Reduced motion holds a fixed gentle angle.

## The story

Chapters change over through the shader transition (chromatic aberration, slice
displacement, a dip in exposure, a breath of noise), never through black. The pointer
is drawn in WebGL: a ring that trails the cursor and opens on anything interactive.
The timeline on the left shows read progress and the hovered chapter's headline.

Scroll progress 0 to 0.56 is the story (`SECTIONS.story` in `Experience.js`); each
chapter's share comes from its `weight` in `src/data/chapters.js`, where all chapter
copy lives. Scrolling up replays the chapters in reverse because every chapter is a
pure function of progress; the dots of the timeline on the left are clickable. What
each chapter computes, all in the browser (checked by `npm run verify`):

| chapter | live visual |
|---------|-------------|
| 0 the number that does not exist | the complex plane is drawn: number line, then a second axis rises at 90°, then z = 0.6 + 0.9i with a and b |
| 1 1918, Gaston Julia | a Julia set (c = −0.7269 + 0.1889i) is pencil-drawn by an angular wipe with the iteration count ramping, then shaded |
| 2 1980, Benoit Mandelbrot | the set resolves from 26-pixel, two-level blocks to full quality |
| 3 a map of universes | the cursor is c: orbit polyline, a portal with the Julia set of c, inside/outside verdict; click dives into that world, "back to the map" returns |
| 4 1975, Feigenbaum | camera travels along the needle to c∞ = −1.401155; period-doubling points c₁…c₁₁ found by Newton on the cycle multiplier, the bifurcation diagram drawn underneath aligned to the bulbs (x axis rescaled by α = 2.5029 per δ of zoom), bulb widths bracketed and their ratio shown as the bulbs resolve: 4.2337, 4.5515, … 4.6692 |
| 5 1991, Dave Boll | c = −0.75 + iε is iterated with escape radius 2, about 1.5 million steps per frame, until ε = 10⁻⁷: 33, 315, 3143, 31417, 314160, 3141593, 31415927; the digits of π light up as they are reproduced |
| 6 the sunflower | bulbs at internal angles 1/2, 1/3, 2/5, 3/8, 5/13, 8/21, 13/34 are circled and numbered with their periods, a Vogel sunflower grows beside them with its 21 and 34 parastichies, then the camera dives to the 21-armed junction of the 8/21 limb (the first preimage of the α fixed point, solved by Newton) |
| 7 coincidence? | recap, one line at a time, then the title alone; the Descent begins |

## Audio

`src/audio/Sonata.js` plays an original slow, dark organ piece in the spirit of a
space-film score, generated with the Web Audio API: a held A pedal (55 Hz, with its
sub-octave, fifth and octave, swelling slowly), low church-organ chords from periodic
waves that change every twenty seconds over a 160-second cycle (Am, Fmaj7, Em7, Dm7,
Am add9, Fmaj7, Cmaj7, Am7 add9), a four-note figure in quarter notes at 48 bpm that
ticks only while a chord settles and then falls silent, and one long tenor note late in
most chords, all through a 900 Hz low-pass and a 7-second convolution reverb whose
impulse is generated at start. Every event is a pure function of musical time from a
lookahead scheduler, so the piece loops exactly. Nothing is quoted from any existing
recording or score. Pitch never follows scroll; zoom depth opens the filter by at most
500 Hz and brings the figure forward.
`src/audio/Drone.js`, the beatless ambience it extends, is still there: swap the import
in `Experience.js` to use it instead. A singing-bowl strike (four inharmonic partials, slow
beating, long decay) marks each new chapter, each chapter on its own pentatonic note; landmarks get a smaller one. It fades in
over 4 seconds after the first gesture, at a low default level, with the mute toggle
(button, `M`, or the hidden accessible button). To use an original recording instead,
construct `new Drone({ file: '/ambience.ogg' })` in `Experience.js`: the file loops
through the same filter, reverb and master chain.

## The maths

- Iteration `z -> z^2 + c`, bailout radius 256 (`BAILOUT2 = 65536`) for smooth colouring
  `nu = n + 1 - log2(log|z|)`.
- Distance estimation from the running derivative `dz/dc`, used for anti-aliased
  boundaries, the filament glow and a normal-map style lighting term.
- Interior tests: main cardioid and period-2 bulb are skipped analytically; a periodicity
  check catches other interior points early in the float shader; for nucleus (periodic)
  references the perturbation shader detects interior pixels by watching the one-period
  return map converge.

### Precision ladder

| zoom (10^x) | mode          | how                                                                 |
|-------------|---------------|---------------------------------------------------------------------|
| < 4         | `float32`     | plain fragment-shader iteration                                     |
| 4 – 9       | `double`      | two-float (double-float) arithmetic in the shader                   |
| >= 9        | `perturbation`| one BigInt reference orbit from the worker, GPU iterates deltas      |

Perturbation keeps the per-pixel delta in units of the view scale `s`
(`delta = s * d`), so float32 covers zooms to about 10^36. Rebasing follows Zhuoran:
when `|z| < |s d|` the pixel restarts along the reference from `Z_0 = 0`, which removes
the classic glitches without a second pass. Reference orbits are nuclei (periodic
points) wherever a landmark is a satellite copy, so the reference never escapes and the
orbit wraps every period; other landmarks use the Misiurewicz point itself with enough
digits that the reference stays bounded for the whole iteration budget.

On start the renderer renders one test pixel with the double-float shader and compares
it with a CPU double computation. Some drivers (ANGLE on D3D11 was observed) fold the
two-float arithmetic back into single floats; when that happens the page logs a warning
and switches to perturbation from zoom 10^4 instead of 10^9. There is no visible
difference.

### Camera

`Camera` stores the view centre as a 320-bit fixed-point anchor plus a double offset
that is folded into the anchor whenever it grows past one view height. Scroll
reversibility is exact because the path is a pure function of scroll progress.

## Editing the journey

`src/data/landmarks.js` is a plain array of keyframes the camera falls towards:
`re`, `im` (decimal strings), `zoom` (10^x), `rotation`, `dwell`, optional `cut`
(dissolve instead of zoom), `period` + `nucleusRe/Im` (use a nucleus as the reference),
`iterations` (budget), `blurb`, and `loop` on the last entry. Edit it by hand, or change
the search in `tools/find-path.mjs` and run `npm run path` to recompute everything
(Misiurewicz point, satellite, nested copy, destination minibrot, rotations and
iteration budgets; about three seconds).

## Performance model

- While moving, the fractal renders at a reduced resolution and is reprojected over the
  previous frame; when still, it refines to full resolution in horizontal bands and then
  accumulates 24 jittered samples (supersampling), after which the GPU idles.
- A `WorkBudget` measures the GPU with `EXT_disjoint_timer_query_webgl2` (falling back
  to frame timing) and bounds every draw call, so a 45 000-iteration frame at 10^31 never
  stalls the driver: on an integrated GPU a still frame refines over a few seconds; on a
  desktop GPU it is near-instant.
- All shader variants are compiled during the preloader; reference orbits for every
  landmark are computed in the worker before the site enters.

## Controls

Scroll (or arrow keys / space) to read and descend; scroll up to reverse. Chapter 3:
move the cursor to choose `c`, click to enter its world, "back to the map" to return.
Timeline dots jump to a chapter. Explore: drag to pan, wheel or pinch to zoom, double-tap
to dive, arrow keys to pan, `+`/`-` to zoom, `R` to reset, `M` to mute. Share copies a
URL with `#c=<re>,<im>&z=<zoom>&r=<rotation>`. Footer links fly the camera to landmarks.

## Accessibility

Hidden semantic HTML (`<main class="semantic">`) describes every section and landmark;
sound and share are real buttons; the page honours `prefers-reduced-motion` (cross-fades
instead of zooming, lighter grain); the canvas falls back to a text notice without WebGL 2.
