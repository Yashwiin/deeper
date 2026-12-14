// ---- shared fractal shading -------------------------------------------
// Included (string-concatenated) into every fractal fragment shader.
#define BAILOUT2 65536.0   // escape radius 256, squared: smooth colouring needs a big bailout

uniform float uMaxIter;
uniform vec3 uPalA, uPalB, uPalC, uPalD; // cosine gradient
uniform vec3 uAccentWarm;                 // filament accent
uniform vec3 uInteriorCol;
uniform float uHue;                       // hue drift with depth
uniform float uDepth;                     // 0 at the surface .. 1 deep: structure denser than pixels
uniform vec2 uLight;                      // light direction (normal-map trick)
uniform float uGlass;                     // strength of embossed shading

vec2 cmul(vec2 a, vec2 b) { return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
vec2 cdiv(vec2 a, vec2 b) { float d = dot(b, b); return vec2(a.x * b.x + a.y * b.y, a.y * b.x - a.x * b.y) / d; }

// Continuous iteration count: nu = n + 1 - log2(log2|z|)
float smoothIter(float n, float r2) { return n + 1.0 - log2(0.5 * log2(r2)); }

// Cold monochrome: channels stay nearly in phase; depth (uHue) drifts the tint between steel-blue and slate.
vec3 palette(float t) {
  vec3 ph = uPalD + uHue * vec3(0.55, 0.40, 0.70);
  return max(uPalA + uPalB * cos(6.2831853 * (uPalC * t + ph)), vec3(0.0));
}

// z: final iterate, der: dz/dc (or dz/dz0 for Julia), pxComplex: size of one pixel in the same units as z/der
vec4 shadeExterior(float nu, vec2 z, vec2 der, float pxComplex) {
  float t = log2(nu + 2.0) * 0.21;
  vec3 col = palette(t);

  // Milnor/normal-map lighting: u = z / z' points along the exterior gradient
  float dl = length(der);
  vec2 u = vec2(0.0, 1.0);
  if (dl > 1e-30 && dl < 1e30) { u = cdiv(z, der); float ul = length(u); u = ul > 0.0 ? u / ul : vec2(0.0, 1.0); }
  float lit = clamp(dot(u, uLight) * 0.5 + 0.5, 0.0, 1.0);
  lit = pow(lit, 1.4);
  col *= mix(1.0, 0.25 + 1.25 * lit, uGlass);

  // Distance estimate in pixels: DE = |z| ln|z| / |z'|
  float zl = max(length(z), 1.0001);
  float de = (dl < 1e30) ? (zl * log(zl)) / max(dl, 1e-30) / pxComplex : 0.0;
  float fil = exp(-de * 0.45);                // filament glow
  // far from any structure the plane falls back to deep space: the nebula lives on the filaments
  float near = exp(-de * 0.012);
  col *= mix(0.22, 1.0, near) * mix(1.0, 0.58, uDepth);   // and the deep, dense layers stay darker
  // the glow is amber only on the far, sparse filaments (low iteration counts); the dense
  // structure near the boundary, and everything deep down, glows cold so the image stays monochrome
  float warmth = (1.0 - smoothstep(5.0, 7.6, log2(nu + 2.0))) * (1.0 - uDepth);
  vec3 glowCol = mix(vec3(0.62, 0.52, 1.0), uAccentWarm, warmth);
  col += glowCol * fil * mix(0.85, 0.24, uDepth) * mix(0.7, 1.0, warmth);
  float floorK = mix(0.5, 0.7, uDepth);
  col *= floorK + (1.0 - floorK) * smoothstep(0.0, 1.5, de); // anti-aliased approach to the boundary
  col = max(col, vec3(0.02, 0.018, 0.04));         // never fully black: deep space, not void
  col = max(col, vec3(0.0));
  return vec4(col, clamp(nu / uMaxIter, 0.0, 1.0));
}

vec4 shadeInterior() { return vec4(uInteriorCol, 1.0); }
