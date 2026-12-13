precision highp float;
uniform sampler2D tAtlas;
uniform float uTime;
in vec2 vUv;
in vec4 vColor;
in vec2 vFx;
in vec2 vLocal;
out vec4 fragColor;
float hash11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float cov(vec2 uv) {
  float d = texture(tAtlas, uv).r;
  float w = max(fwidth(d) * 0.8, 0.002);
  return smoothstep(0.5 - w, 0.5 + w, d);
}
void main() {
  vec2 uv = vUv;
  float g = vFx.x;
  vec3 rgb;
  float a;
  if (g > 0.001) {
    float row = floor(vLocal.y * 5.0 + floor(uTime * 18.0) + vFx.y * 10.0);
    float h = hash11(row + vFx.y * 91.0);
    if (h > 1.0 - g * 0.7) uv.x += (hash11(row * 2.3) - 0.5) * 0.02 * g;
    vec2 split = vec2(0.0035 * g, 0.0);
    float cr = cov(uv + split), cg = cov(uv), cb = cov(uv - split);
    a = max(max(cr, cg), cb);
    rgb = vColor.rgb * vec3(cr, cg, cb) / max(a, 1e-4);
  } else {
    a = cov(uv);
    rgb = vColor.rgb;
  }
  fragColor = vec4(rgb, vColor.a * a);
}
