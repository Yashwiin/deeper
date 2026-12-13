// Temporal resolve: blends this frame's (possibly low-res, rendered into the
// lower-left uCurScale fraction of tCurrent) fractal with the previous resolve
// output, reprojected through the camera delta. While the camera is still this
// accumulates jittered samples into a supersampled image; while moving it hides
// the cost of recomputation.
uniform sampler2D tCurrent;
uniform sampler2D tHistory;
uniform mat2 uReprojM;
uniform vec2 uReprojOff;
uniform vec2 uAspect;    // (width/height, 1)
uniform float uBlend;    // weight of the current frame
uniform float uCurScale; // fraction of tCurrent that holds this frame
uniform vec2 uTexel;     // 1 / size of tCurrent
uniform vec2 uBand;      // rows [y0, y1) of the frame rendered this pass (0..1); the rest keeps history
in vec2 vUv;
void main() {
  if (vUv.y < uBand.x || vUv.y >= uBand.y) { gl_FragColor = texture(tHistory, vUv); return; }
  vec2 cuv = clamp(vUv * uCurScale, uTexel * 0.5, vec2(uCurScale) - uTexel * 0.5);
  vec4 cur = texture(tCurrent, cuv);
  if (any(isnan(cur)) || any(isinf(cur))) cur = vec4(0.0, 0.0, 0.0, 1.0);
  vec2 p = (vUv - 0.5) * 2.0 * uAspect;
  vec2 ph = uReprojM * p + uReprojOff;
  vec2 uvh = ph / (2.0 * uAspect) + 0.5;
  float valid = (uvh.x > 0.0 && uvh.x < 1.0 && uvh.y > 0.0 && uvh.y < 1.0) ? 1.0 : 0.0;
  vec4 hist = texture(tHistory, uvh);
  float w = mix(1.0, uBlend, valid);
  gl_FragColor = mix(hist, cur, w);
}
