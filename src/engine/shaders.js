// Loads the .glsl sources and adapts them for three.js GLSL3 ShaderMaterials
// (three injects the version line, precision defaults and the fragment output).
import common from '../shaders/common.glsl?raw';
import quadVert from '../shaders/quad.vert?raw';
import mandelFloat from '../shaders/mandel_float.frag?raw';
import mandelDD from '../shaders/mandel_dd.frag?raw';
import mandelPerturb from '../shaders/mandel_perturb.frag?raw';
import julia from '../shaders/julia.frag?raw';
import resolve from '../shaders/resolve.frag?raw';
import bright from '../shaders/bright.frag?raw';
import blur from '../shaders/blur.frag?raw';
import post from '../shaders/post.frag?raw';
import textVert from '../shaders/text.vert?raw';
import textFrag from '../shaders/text.frag?raw';

function frag(src) {
  let s = src
    .replace('//__COMMON__', common)
    .replace(/^\s*precision\s+highp\s+(float|int)\s*;\s*$/gm, '')
    .replace(/\bgl_FragColor\b/g, 'fragColor');
  // three.js does not alias gl_FragColor for GLSL3 ShaderMaterials: declare our output
  if (!/out\s+vec4\s+fragColor\s*;/.test(s)) s = 'out vec4 fragColor;\n' + s;
  return s;
}
function vert(src) { return src.replace(/^\s*precision\s+highp\s+(float|int)\s*;\s*$/gm, ''); }

export const SH = {
  quadVert: vert(quadVert),
  mandelFloat: frag(mandelFloat),
  mandelDD: frag(mandelDD),
  mandelPerturb: frag(mandelPerturb),
  julia: frag(julia),
  resolve: frag(resolve),
  bright: frag(bright),
  blur: frag(blur),
  post: frag(post),
  textVert: vert(textVert),
  textFrag: frag(textFrag)
};
