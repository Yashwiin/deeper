// Thin technical line-work drawn over the composite: orbit polylines, markers,
// leader lines. Screen-space pixel coordinates, additive blending.
import * as THREE from 'three';

const MAX_SEG = 8192;

export class Overlay {
  constructor() {
    this.scene = new THREE.Scene();
    this.cam = new THREE.OrthographicCamera(0, 1, 0, 1, 0, 1);
    const geo = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(MAX_SEG * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.col = new THREE.BufferAttribute(new Float32Array(MAX_SEG * 2 * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.pos); geo.setAttribute('color', this.col);
    this.geo = geo;
    const mat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthTest: false });
    // LineBasicMaterial vertexColors expects vec3; use a tiny custom shader to honour alpha
    this.mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: `in vec4 color; out vec4 vColor; void main(){ vColor = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `in vec4 vColor; out vec4 fragColor; void main(){ fragColor = vec4(vColor.rgb * vColor.a, vColor.a); }`,
      transparent: true, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false
    });
    void mat;
    this.lines = new THREE.LineSegments(geo, this.mat);
    this.lines.frustumCulled = false;
    this.scene.add(this.lines);
    this.n = 0;
    this.images = []; this.nImg = 0;
  }
  /** Draw a texture as a screen-space rectangle (px). */
  image(texture, x, y, w, h, alpha = 1, tint = [1, 1, 1]) {
    let it = this.images[this.nImg];
    if (!it) {
      const mat = new THREE.MeshBasicMaterial({ map: texture, transparent: true, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat); mesh.frustumCulled = false;
      it = { mesh, mat }; this.images.push(it); this.scene.add(mesh);
    }
    it.mat.map = texture; it.mat.opacity = alpha; it.mat.color.setRGB(tint[0], tint[1], tint[2]);
    it.mesh.position.set(x + w / 2, y + h / 2, 0); it.mesh.scale.set(w, h, 1); it.mesh.visible = true;
    this.nImg++;
  }
  begin(width, height) {
    this.n = 0;
    for (let i = 0; i < this.images.length; i++) this.images[i].mesh.visible = false;
    this.nImg = 0;
    this.cam.left = 0; this.cam.right = width; this.cam.top = 0; this.cam.bottom = height;
    this.cam.updateProjectionMatrix();
  }
  seg(x0, y0, x1, y1, r, g, b, a) {
    if (this.n >= MAX_SEG) return;
    const i = this.n * 2;
    const P = this.pos.array, C = this.col.array;
    P[i * 3] = x0; P[i * 3 + 1] = y0; P[i * 3 + 2] = 0; P[i * 3 + 3] = x1; P[i * 3 + 4] = y1; P[i * 3 + 5] = 0;
    C[i * 4] = r; C[i * 4 + 1] = g; C[i * 4 + 2] = b; C[i * 4 + 3] = a;
    C[i * 4 + 4] = r; C[i * 4 + 5] = g; C[i * 4 + 6] = b; C[i * 4 + 7] = a;
    this.n++;
  }
  polyline(pts, r, g, b, a, fade = true) {
    for (let i = 1; i < pts.length; i++) {
      const k = fade ? 1 - i / pts.length : 1;
      this.seg(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], r, g, b, a * (0.15 + 0.85 * k));
    }
  }
  circle(cx, cy, rad, r, g, b, a, segs = 48) {
    for (let i = 0; i < segs; i++) {
      const t0 = (i / segs) * Math.PI * 2, t1 = ((i + 1) / segs) * Math.PI * 2;
      this.seg(cx + Math.cos(t0) * rad, cy + Math.sin(t0) * rad, cx + Math.cos(t1) * rad, cy + Math.sin(t1) * rad, r, g, b, a);
    }
  }
  cross(cx, cy, s, r, g, b, a) {
    this.seg(cx - s, cy, cx + s, cy, r, g, b, a);
    this.seg(cx, cy - s, cx, cy + s, r, g, b, a);
  }
  render(gl) {
    if (this.n === 0 && this.nImg === 0) return;
    this.lines.visible = this.n > 0;
    this.geo.setDrawRange(0, this.n * 2);
    this.pos.needsUpdate = true; this.col.needsUpdate = true;
    this.pos.updateRanges = []; this.col.updateRanges = [];
    gl.setRenderTarget(null);
    gl.render(this.scene, this.cam);
  }
}
