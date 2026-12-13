// Final composite: iteration-count dissolve, Mandelbrot/Julia split or blend,
// Julia lens, chromatic aberration, digital displacement, bloom, grain, vignette.
precision highp float;
uniform sampler2D tScene;   // resolved fractal
uniform sampler2D tAlt;     // alternate fractal view (loop cross-fade target)
uniform sampler2D tJulia;   // Julia render (lower-left uJuliaScale fraction)
uniform float uJuliaScale;
uniform float uAltScale;    // fraction of tAlt that holds the alternate view
uniform sampler2D tBloom;
uniform vec2 uRes;
uniform float uTime;
uniform float uAberration;  // in pixels
uniform float uBloom;
uniform float uGrain;
uniform float uVignette;
uniform float uDissolve;    // 0: scene, 1: alt
uniform float uDisplace;    // slice displacement amount
uniform float uSplit;       // < 0: off, else divider x in uv
uniform float uJuliaMix;    // blended view amount
uniform vec4 uLens;         // (cx, cy) uv, radius px, opacity
uniform float uFade;        // multiply (0 = black)
uniform float uExposure;
uniform float uPixelate;    // block size in device px (0 = off)
uniform float uPosterize;   // grey levels (0 = off)
in vec2 vUv;
out vec4 fragColor;

float hash11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }

vec3 sceneAt(vec2 uv) {
  vec2 duv = uv;
  if (uDisplace > 0.0) {
    float row = floor(uv.y * 48.0 + floor(uTime * 9.0) * 7.0);
    float h = hash11(row + 17.0);
    float h2 = hash11(row * 3.1 + floor(uTime * 13.0));
    if (h > 1.0 - uDisplace * 0.22) duv.x += (h2 - 0.5) * 0.09 * uDisplace;
  }
  vec4 a = texture(tScene, duv);
  vec3 col = a.rgb;
  if (uDissolve > 0.0) {
    vec4 b = texture(tAlt, clamp(duv * uAltScale, vec2(0.0), vec2(uAltScale) - 0.001));
    float n = hash21(floor(duv * uRes / 3.0));
    // low-iteration (far) pixels dissolve first, interior last
    float k = clamp((uDissolve * 1.6 - a.a * 1.2 - n * 0.25) / 0.18, 0.0, 1.0);
    col = mix(col, b.rgb, k);
  }
  if (uSplit >= 0.0 || uJuliaMix > 0.0) {
    vec3 j = texture(tJulia, clamp(duv * uJuliaScale, vec2(0.0), vec2(uJuliaScale) - 0.001)).rgb;
    if (uSplit >= 0.0) {
      float e = smoothstep(uSplit - 0.0015, uSplit + 0.0015, duv.x);
      col = mix(col, j, e);
      float line = exp(-abs(duv.x - uSplit) * uRes.x * 0.6);
      col += vec3(0.56, 0.70, 0.85) * line * 0.6;
    }
    col = mix(col, j, uJuliaMix);
  }
  return col;
}

void main() {
  vec2 uv = vUv;
  if (uPixelate > 1.0) uv = (floor(uv * uRes / uPixelate) + 0.5) * uPixelate / uRes;
  vec2 d = (uv - 0.5);
  float r = length(d);
  vec2 ab = d * (uAberration / uRes.x) * (0.5 + 2.0 * r * r);
  vec3 col;
  col.r = sceneAt(uv + ab).r;
  col.g = sceneAt(uv).g;
  col.b = sceneAt(uv - ab).b;

  // Julia lens
  if (uLens.w > 0.0) {
    vec2 dp = (uv - uLens.xy) * uRes;
    float dist = length(dp);
    float rad = uLens.z;
    if (dist < rad + 2.0) {
      vec2 juv = 0.5 + dp / (2.0 * rad) * vec2(uRes.y / uRes.x, 1.0);
      vec3 j = texture(tJulia, clamp(juv, vec2(0.0), vec2(1.0)) * uJuliaScale).rgb;
      float inside = 1.0 - smoothstep(rad - 1.5, rad + 0.5, dist);
      float rim = smoothstep(rad - 3.0, rad - 0.5, dist) * inside;
      col = mix(col, j * 1.1 + vec3(0.56, 0.70, 0.85) * rim * 0.8, inside * uLens.w);
    }
  }

  if (uPosterize > 0.5) { float l = dot(col, vec3(0.3, 0.5, 0.2)); l = floor(l * uPosterize + 0.5) / uPosterize; col = vec3(l) * vec3(0.86, 0.9, 0.96); }
  col += texture(tBloom, uv).rgb * uBloom;
  col *= uExposure;
  // filmic-ish curve
  col = col / (1.0 + col * 0.35);
  float vig = 1.0 - uVignette * smoothstep(0.35, 0.95, r * 1.35);
  col *= vig;
  float g = hash21(uv * uRes + fract(uTime * 7.0) * 100.0) - 0.5;
  col += g * uGrain;
  col *= uFade;
  fragColor = vec4(col, 1.0);
}
