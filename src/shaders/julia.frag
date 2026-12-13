// Julia set of z -> z^2 + c for a fixed c (float precision; always shallow).
precision highp float;
precision highp int;
uniform vec2 uRes;
uniform vec2 uJitter;
uniform vec2 uCenter;
uniform float uScale;
uniform mat2 uRot;
uniform vec2 uC;
uniform float uSketch;  // 1: pencil strokes along the boundary only, 0: full shading
uniform float uWipe;    // angle (0..2pi) up to which the drawing exists; >= 6.3: all
out vec4 fragColor;
//__COMMON__

void main() {
  vec2 p = (gl_FragCoord.xy + uJitter - 0.5 * uRes) / (0.5 * uRes.y);
  float px = 2.0 * uScale / uRes.y;
  if (uWipe < 6.3) {
    float ang = atan(p.y, p.x) + 3.14159265;
    if (ang > uWipe) { fragColor = vec4(0.018, 0.02, 0.027, 0.0); return; }
    // a thin pencil line at the wipe front
    if (ang > uWipe - 0.004 && length(p) > 0.05) { fragColor = vec4(0.26, 0.32, 0.4, 0.0); return; }
  }
  vec2 z = uCenter + uRot * (p * uScale);
  vec2 der = vec2(1.0, 0.0), zOld = z;
  float n = 0.0; bool escaped = false;
  for (int i = 0; i < 100000; i++) {
    if (float(i) >= uMaxIter) break;
    der = 2.0 * cmul(z, der);
    z = cmul(z, z) + uC;
    n += 1.0;
    float r2 = dot(z, z);
    if (r2 > BAILOUT2) { escaped = true; break; }
    if ((i & 31) == 31) { vec2 d = z - zOld; if (dot(d, d) < 1e-14) break; zOld = z; }
  }
  vec4 shaded = escaped ? shadeExterior(smoothIter(n, dot(z, z)), z, der, px) : shadeInterior();
  if (uSketch > 0.001) {
    // pencil: a stroke where the distance estimate is within a pixel or two of the boundary
    float dl = length(der), zl = max(length(z), 1.0001);
    float de = escaped && dl > 1e-30 ? (zl * log(zl)) / dl / px : 0.0;
    float stroke = escaped ? exp(-de * de * 0.35) : 0.0;
    float grainy = 0.55 + 0.45 * fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
    vec3 pencil = vec3(0.018, 0.02, 0.027) + vec3(0.78, 0.82, 0.88) * stroke * grainy * 0.9;
    shaded.rgb = mix(shaded.rgb, pencil, uSketch);
  }
  fragColor = shaded;
}
