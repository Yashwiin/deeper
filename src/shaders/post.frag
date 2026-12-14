// Final composite. The resolved fractal is a flat image of a plane; this pass looks at
// that plane through a perspective camera (uCam*), with parallax relief from the
// iteration-count height field, a starfield and nebula haze where the plane is empty
// space, then the Julia views, chromatic aberration, digital displacement, bloom,
// grain and vignette.
precision highp float;
uniform sampler2D tScene;   // resolved fractal (rgb colour, a = nu / maxIter: the height field)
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
// the 3D view
uniform vec3 uCamPos, uCamRight, uCamUp, uCamFwd;
uniform float uCamD;        // distance of the image plane (1 / tan(half fov))
uniform float uFrame;       // the fractal image covers uFrame screen half-heights
uniform float uRelief;      // height of the relief in plane units
uniform float uSky;         // starfield / nebula amount
uniform float uSkyHue;      // nebula tint drift
uniform float uScrim;       // darkening behind the text blocks (0..1)
in vec2 vUv;
out vec4 fragColor;

float hash11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec2 hash22(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int k = 0; k < 5; k++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }

float aspect() { return uRes.x / uRes.y; }
// screen uv -> plane coordinates (half-height units); also returns the ray direction
vec2 toPlane(vec2 uv, out vec3 D) {
  vec2 s = vec2((uv.x - 0.5) * 2.0 * aspect(), (uv.y - 0.5) * 2.0);
  D = uCamRight * s.x + uCamUp * s.y + uCamFwd * uCamD;
  float dz = min(D.z, -1e-4);
  float t = -uCamPos.z / dz;
  return uCamPos.xy + t * D.xy;
}
vec2 planeToUv(vec2 q) { return vec2(q.x / (2.0 * aspect() * uFrame) + 0.5, q.y / (2.0 * uFrame) + 0.5); }
float heightAt(vec2 uv) { float h = texture(tScene, uv).a; return sqrt(clamp(h, 0.0, 1.0)); }

// parallax relief: walk the view ray down through the height field (in plane units)
vec2 relief(vec2 q, vec3 D) {
  if (uRelief < 1e-4) return q;
  float H = uRelief;
  vec2 slope = D.xy / max(-D.z, 0.05);           // plane offset per unit of height descended
  vec2 qTop = q - slope * H;                     // where the ray crosses the top of the relief
  const int N = 12;
  float dh = 1.0 / float(N);
  float prevDiff = 0.0; vec2 prevQ = qTop;
  for (int k = 1; k <= N; k++) {
    float layer = 1.0 - float(k) * dh;             // relative height of this layer
    vec2 qk = qTop + slope * H * float(k) * dh;
    float field = heightAt(planeToUv(qk));
    float diff = field - layer;                    // > 0: the surface is above this layer: hit
    if (diff > 0.0) {
      float w = clamp(diff / max(1e-5, diff - prevDiff), 0.0, 1.0);
      return mix(qk, prevQ, w);
    }
    prevDiff = diff; prevQ = qk;
  }
  return q;
}

// stars and nebula on the sky sphere, by ray direction, so they move with the camera
vec3 sky(vec3 D) {
  vec3 d = normalize(D);
  vec2 g = d.xy / max(0.15, -d.z);                 // gnomonic projection of the view direction
  vec3 col = vec3(0.0);
  // nebula haze: two tints, slow drift
  float n1 = fbm(g * 1.6 + vec2(3.1, 7.7) + uTime * 0.004);
  float n2 = fbm(g * 3.1 - vec2(9.2, 1.3) - uTime * 0.003);
  vec3 tintA = mix(vec3(0.22, 0.12, 0.48), vec3(0.10, 0.30, 0.55), 0.5 + 0.5 * sin(uSkyHue * 6.2831));
  vec3 tintB = mix(vec3(0.55, 0.16, 0.40), vec3(0.16, 0.42, 0.55), 0.5 + 0.5 * cos(uSkyHue * 6.2831 + 1.0));
  col += tintA * smoothstep(0.35, 0.85, n1) * 0.55 + tintB * smoothstep(0.45, 0.9, n2) * 0.45;
  // three layers of stars at different scales
  for (int L = 0; L < 3; L++) {
    float scale = 70.0 + 55.0 * float(L);
    vec2 p = g * scale + float(L) * 31.7;
    vec2 cell = floor(p), f = fract(p);
    vec2 r = hash22(cell);
    float sz = hash21(cell + 4.2);
    if (sz < 0.78) continue;                       // most cells are empty
    vec2 pos = 0.15 + 0.7 * r;
    float dist = length(f - pos) * (1.0 + float(L) * 0.4);
    float bright = (sz - 0.78) / 0.22;
    float tw = 0.75 + 0.25 * sin(uTime * (1.5 + 3.0 * r.x) + r.y * 20.0);
    float star = exp(-dist * dist * 160.0) * bright * tw;
    vec3 sc = mix(vec3(0.75, 0.82, 1.0), vec3(1.0, 0.85, 0.65), r.x * r.x);
    col += sc * star * (1.6 - 0.4 * float(L));
  }
  return col;
}

vec3 sceneAt(vec2 puv, float h) {
  vec2 duv = puv;
  if (uDisplace > 0.0) {
    float row = floor(duv.y * 48.0 + floor(uTime * 9.0) * 7.0);
    float hh = hash11(row + 17.0);
    float h2 = hash11(row * 3.1 + floor(uTime * 13.0));
    if (hh > 1.0 - uDisplace * 0.22) duv.x += (h2 - 0.5) * 0.09 * uDisplace;
  }
  vec4 a = texture(tScene, duv);
  vec3 col = a.rgb;
  if (uDissolve > 0.0) {
    vec4 b = texture(tAlt, clamp(duv * uAltScale, vec2(0.0), vec2(uAltScale) - 0.001));
    float n = hash21(floor(duv * uRes / 3.0));
    float k = clamp((uDissolve * 1.6 - a.a * 1.2 - n * 0.25) / 0.18, 0.0, 1.0);
    col = mix(col, b.rgb, k);
  }
  if (uSplit >= 0.0 || uJuliaMix > 0.0) {
    // the Julia image is screen-sized: undo the frame margin so it fills the screen at pitch 0
    vec2 juv = (duv - 0.5) * uFrame + 0.5;
    vec3 j = texture(tJulia, clamp(juv, vec2(0.0), vec2(1.0)) * uJuliaScale).rgb;
    if (uSplit >= 0.0) {
      float e = smoothstep(uSplit - 0.0015, uSplit + 0.0015, juv.x);
      col = mix(col, j, e);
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

  // the plane under this pixel, with relief
  vec3 D;
  vec2 q = toPlane(uv, D);
  q = relief(q, D);
  vec2 puv = planeToUv(q);
  float h = texture(tScene, puv).a;

  // chromatic aberration, applied in plane space
  vec2 ab = d * (uAberration / uRes.x) * (0.5 + 2.0 * r * r) / uFrame;
  vec3 col;
  col.r = sceneAt(puv + ab, h).r;
  col.g = sceneAt(puv, h).g;
  col.b = sceneAt(puv - ab, h).b;

  // space shows through where the plane is empty (far from the set); beyond the plane there is only sky
  float outside = 1.0 - (step(0.0, puv.x) * step(puv.x, 1.0) * step(0.0, puv.y) * step(puv.y, 1.0));
  float lum = dot(col, vec3(0.3, 0.5, 0.2));
  float space = max(max(outside, 1.0 - smoothstep(0.01, 0.10, h)), 0.85 * smoothstep(0.14, 0.03, lum)) * (1.0 - uJuliaMix);
  if (uSky > 0.0 && space > 0.001) col = mix(col, col * 0.6 + sky(D), space * uSky);

  // Julia lens, in screen space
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

  if (uPosterize > 0.5) { float l = dot(col, vec3(0.3, 0.5, 0.2)) * 0.7; l = floor(l * uPosterize + 0.5) / uPosterize; col = vec3(l) * vec3(0.86, 0.9, 0.96); }
  col += texture(tBloom, puv).rgb * uBloom * (1.0 - uJuliaMix);
  col *= uExposure * 1.12;
  col = col / (1.0 + col * 0.32);
  float vig = 1.0 - uVignette * smoothstep(0.35, 0.95, r * 1.35);
  col *= vig;
  // soft scrims where the type sits: the left text column, the top-right panels, the bottom strip
  float sL = smoothstep(0.46, 0.04, uv.x) * smoothstep(0.66, 0.40, uv.y) * smoothstep(0.06, 0.24, uv.y);
  float sR = smoothstep(0.58, 0.96, uv.x) * smoothstep(0.62, 0.92, uv.y);
  float sB = smoothstep(0.17, 0.0, uv.y);
  float sT = smoothstep(0.1, 0.0, uv.y + 1.0 - uv.y) * 0.0 + smoothstep(0.86, 1.0, uv.y) * 0.5;
  col *= 1.0 - uScrim * min(0.6, 0.55 * sL + 0.45 * sR + 0.4 * sB + 0.35 * sT);
  float g = hash21(uv * uRes + fract(uTime * 7.0) * 100.0) - 0.5;
  col += g * uGrain;
  col *= uFade;
  fragColor = vec4(col, 1.0);
}
