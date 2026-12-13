precision highp float;
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uThreshold;
in vec2 vUv;
out vec4 fragColor;
void main() {
  vec3 c = texture(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb
         + texture(tSrc, vUv + uTexel * vec2( 1.0, -1.0)).rgb
         + texture(tSrc, vUv + uTexel * vec2(-1.0,  1.0)).rgb
         + texture(tSrc, vUv + uTexel * vec2( 1.0,  1.0)).rgb;
  c *= 0.25;
  float l = max(max(c.r, c.g), c.b);
  float k = smoothstep(uThreshold, uThreshold + 0.6, l);
  fragColor = vec4(c * k, 1.0);
}
