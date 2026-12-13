// Level 3 of the precision ladder: perturbation theory with rebasing.
// One high-precision reference orbit Z_n (computed in a Worker, uploaded as
// an RG32F texture). Each pixel iterates only its delta d, kept in units of
// the view scale s (delta = s * d):
//   d_{n+1} = 2 Z_n d_n + s d_n^2 + dc,   z_n = Z_n + s d_n
// Rebasing (Zhuoran): when |z_n| < |s d_n|, restart along the reference from
// Z_0 = 0 with d := z_n / s. This removes the classic perturbation glitches.
precision highp float;
precision highp int;
precision highp sampler2D;
uniform vec2 uRes;
uniform vec2 uJitter;
uniform float uScale;      // s: half-height of the view
uniform mat2 uRot;
uniform vec2 uDc0;         // (center - reference) / s
uniform sampler2D uRef;    // reference orbit, RG32F, width REF_W
uniform int uRefLen;       // number of valid entries (Z_0 .. Z_{len-1})
uniform int uRefPeriod;    // period p when the reference is a nucleus orbit (Z_p == Z_0 == 0); 0 otherwise
out vec4 fragColor;
//__COMMON__
#define REF_W 4096

vec2 refAt(int m) { return texelFetch(uRef, ivec2(m & (REF_W - 1), m >> 12), 0).rg; }

void main() {
  vec2 p = (gl_FragCoord.xy + uJitter - 0.5 * uRes) / (0.5 * uRes.y);
  float pxS = 2.0 / uRes.y;                 // pixel size in units of s
  vec2 dc = uDc0 + uRot * p;                // per-pixel delta c, in units of s
  float s = uScale;

  vec2 d = vec2(0.0);       // scaled delta
  vec2 derS = vec2(0.0);    // dz/dc * s
  int m = 0;                // index along the reference orbit
  float n = 0.0;
  bool escaped = false, interior = false;
  vec2 z = vec2(0.0);
  // interior test for periodic references: the one-period return map converges
  vec2 wPrev = vec2(0.0); float diffPrev = -1.0; int shrinks = 0; bool haveW = false;
  for (int i = 0; i < 400000; i++) {
    if (n >= uMaxIter) break;
    if (uRefPeriod > 0 && m >= uRefPeriod) {
      // One full period along a nucleus orbit: Z_p = Z_0 = 0, so the delta is
      // already relative to Z_0. Wrap the index and keep d (no precision lost).
      m = 0;
      vec2 wz = s * d;
      if (haveW) {
        float diff = length(wz - wPrev);
        if (diffPrev >= 0.0) { if (diff < diffPrev * 0.5) { shrinks++; if (shrinks >= 2) { interior = true; break; } } else shrinks = 0; }
        diffPrev = diff;
      }
      wPrev = wz; haveW = true;
    }
    vec2 Z = refAt(m);
    vec2 sd = s * d;
    z = Z + sd;
    float r2 = dot(z, z);
    if (r2 > BAILOUT2) { escaped = true; break; }
    if (uRefPeriod == 0 && m > 0 && m + 1 >= uRefLen) {
      // a non-periodic reference ran out before the pixel escaped: continue on
      // the plain orbit from Z_0 = 0 (rare; references carry 2x the budget)
      d = z / s; m = 0; continue;
    }
    if (m > 0 && r2 < dot(sd, sd)) {
      // rebase (Zhuoran): the orbit is closer to Z_0 = 0 than to Z_m
      d = z / s; m = 0; continue;
    }
    derS = 2.0 * cmul(z, derS) + vec2(s, 0.0);
    d = 2.0 * cmul(Z, d) + cmul(sd, d) + dc;
    m += 1;
    n += 1.0;
  }
  if (interior || !escaped) { fragColor = shadeInterior(); return; }
  // DE in pixels: |z| ln|z| / |dz/dc| / pixelComplex = |z| ln|z| / |derS| / pxS
  fragColor = shadeExterior(smoothIter(n, dot(z, z)), z, derS, pxS);
}
