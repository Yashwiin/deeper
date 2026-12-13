// Instanced SDF glyph quads positioned in CSS pixels (origin top-left).
uniform vec2 uRes;
in vec2 aPos;    // top-left of glyph box, px
in vec2 aSize;   // box size, px
in vec4 aUV;     // u0 v0 u1 v1 in the atlas
in vec4 aColor;
in vec2 aFx;     // glitch amount, random seed
out vec2 vUv;
out vec4 vColor;
out vec2 vFx;
out vec2 vLocal;
void main() {
  vec2 p = aPos + uv * aSize;
  vUv = mix(aUV.xy, aUV.zw, uv);
  vColor = aColor;
  vFx = aFx;
  vLocal = uv;
  vec2 ndc = (p / uRes) * 2.0 - 1.0;
  ndc.y = -ndc.y;
  gl_Position = vec4(ndc, 0.0, 1.0);
}
