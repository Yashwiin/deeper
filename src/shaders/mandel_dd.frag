// Level 2 of the precision ladder: emulated double precision (double-float).
precision highp float;
precision highp int;
uniform vec2 uRes;
uniform vec2 uJitter;
uniform vec2 uCenterHi;  // (re.hi, im.hi)
uniform vec2 uCenterLo;  // (re.lo, im.lo)
uniform float uScale;
uniform mat2 uRot;
uniform float uOne;      // == 1.0, defeats constant folding that would break the error terms
out vec4 fragColor;
//__COMMON__

// --- double-float arithmetic (vec2 = hi, lo) ---
vec2 twoSum(float a, float b) { float s = a + b; float bb = s - a; float e = (a - (s - bb)) + (b - bb); return vec2(s, e); }
vec2 quickTwoSum(float a, float b) { float s = a + b; float e = b - (s - a); return vec2(s, e); }
vec2 split(float a) { float t = (4097.0 * uOne) * a; float hi = t - (t - a); return vec2(hi, a - hi); }
vec2 twoProd(float a, float b) {
  float p = a * b;
  vec2 sa = split(a), sb = split(b);
  float err = ((sa.x * sb.x - p) + sa.x * sb.y + sa.y * sb.x) + sa.y * sb.y;
  return vec2(p, err);
}
vec2 dfAdd(vec2 a, vec2 b) {
  vec2 s = twoSum(a.x, b.x);
  vec2 t = twoSum(a.y, b.y);
  s.y += t.x; s = quickTwoSum(s.x, s.y);
  s.y += t.y; return quickTwoSum(s.x, s.y);
}
vec2 dfSub(vec2 a, vec2 b) { return dfAdd(a, -b); }
vec2 dfMul(vec2 a, vec2 b) { vec2 p = twoProd(a.x, b.x); p.y += a.x * b.y + a.y * b.x; return quickTwoSum(p.x, p.y); }
vec2 dfSqr(vec2 a) { vec2 p = twoProd(a.x, a.x); p.y += 2.0 * a.x * a.y; return quickTwoSum(p.x, p.y); }
vec2 dfMul2(vec2 a) { return vec2(a.x * 2.0, a.y * 2.0); }

void main() {
  vec2 p = (gl_FragCoord.xy + uJitter - 0.5 * uRes) / (0.5 * uRes.y);
  float px = 2.0 * uScale / uRes.y;
  vec2 off = uRot * (p * uScale);
  vec2 cr = dfAdd(vec2(uCenterHi.x, uCenterLo.x), vec2(off.x, 0.0));
  vec2 ci = dfAdd(vec2(uCenterHi.y, uCenterLo.y), vec2(off.y, 0.0));
  vec2 c = vec2(cr.x, ci.x);

  float q = (c.x - 0.25) * (c.x - 0.25) + c.y * c.y;
  if (q * (q + (c.x - 0.25)) < 0.25 * c.y * c.y) { fragColor = shadeInterior(); return; }
  if ((c.x + 1.0) * (c.x + 1.0) + c.y * c.y < 0.0625) { fragColor = shadeInterior(); return; }

  vec2 zr = vec2(0.0), zi = vec2(0.0);
  vec2 der = vec2(0.0), zOld = vec2(0.0), z = vec2(0.0);
  float n = 0.0; bool escaped = false;
  for (int i = 0; i < 100000; i++) {
    if (float(i) >= uMaxIter) break;
    der = 2.0 * cmul(z, der) + vec2(1.0, 0.0);
    vec2 zr2 = dfSqr(zr), zi2 = dfSqr(zi), zri = dfMul(zr, zi);
    zr = dfAdd(dfSub(zr2, zi2), cr);
    zi = dfAdd(dfMul2(zri), ci);
    z = vec2(zr.x, zi.x);
    n += 1.0;
    float r2 = dot(z, z);
    if (r2 > BAILOUT2) { escaped = true; break; }
    if ((i & 31) == 31) { vec2 d = z - zOld; if (dot(d, d) < 1e-14) break; zOld = z; }
  }
  if (!escaped) { fragColor = shadeInterior(); return; }
  fragColor = shadeExterior(smoothIter(n, dot(z, z)), z, der, px);
}
