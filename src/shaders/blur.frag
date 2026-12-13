precision highp float;
uniform sampler2D tSrc;
uniform vec2 uDir; // texel-space step
in vec2 vUv;
out vec4 fragColor;
void main() {
  const float w[5] = float[5](0.227027, 0.1945946, 0.1216216, 0.054054, 0.016216);
  vec3 c = texture(tSrc, vUv).rgb * w[0];
  for (int i = 1; i < 5; i++) {
    c += texture(tSrc, vUv + uDir * float(i)).rgb * w[i];
    c += texture(tSrc, vUv - uDir * float(i)).rgb * w[i];
  }
  fragColor = vec4(c, 1.0);
}
