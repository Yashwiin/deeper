// Level 1 of the precision ladder: plain 32-bit float.
precision highp float;
precision highp int;
uniform vec2 uRes;
uniform vec2 uJitter;
uniform vec2 uCenter;
uniform float uScale;   // half-height of the view in complex units
uniform mat2 uRot;
uniform float uNoise;   // intro: perturb c with noise so the set "resolves"
uniform float uTime;
out vec4 fragColor;
//__COMMON__

float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }

void main() {
  vec2 p = (gl_FragCoord.xy + uJitter - 0.5 * uRes) / (0.5 * uRes.y);
  float px = 2.0 * uScale / uRes.y;
  vec2 c = uCenter + uRot * (p * uScale);
  if (uNoise > 0.0) {
    vec2 n = vec2(hash21(gl_FragCoord.xy + uTime), hash21(gl_FragCoord.yx - uTime)) - 0.5;
    c += n * uNoise * uScale;
  }

  // interior shortcuts: main cardioid and period-2 bulb
  float q = (c.x - 0.25) * (c.x - 0.25) + c.y * c.y;
  if (q * (q + (c.x - 0.25)) < 0.25 * c.y * c.y) { fragColor = shadeInterior(); return; }
  if ((c.x + 1.0) * (c.x + 1.0) + c.y * c.y < 0.0625) { fragColor = shadeInterior(); return; }

  vec2 z = vec2(0.0), der = vec2(0.0), zOld = vec2(0.0);
  float n = 0.0;
  bool escaped = false;
  for (int i = 0; i < 100000; i++) {
    if (float(i) >= uMaxIter) break;
    der = 2.0 * cmul(z, der) + vec2(1.0, 0.0);
    z = cmul(z, z) + c;
    n += 1.0;
    float r2 = dot(z, z);
    if (r2 > BAILOUT2) { escaped = true; break; }
    if ((i & 31) == 31) {               // periodicity check
      vec2 d = z - zOld;
      if (dot(d, d) < 1e-14) break;
      zOld = z;
    }
  }
  if (!escaped) { fragColor = shadeInterior(); return; }
  fragColor = shadeExterior(smoothIter(n, dot(z, z)), z, der, px);
}
