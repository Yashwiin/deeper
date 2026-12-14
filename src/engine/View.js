// The 3D view of the fractal plane. The fractal is still computed as a flat image
// (that is what keeps the precision ladder exact); this camera then looks at that
// image as a plane in space: it orbits the centre of the view, tilted by `pitch`
// towards the direction `azimuth`, with a perspective lens. The same maths runs in
// the post shader (screen -> plane, with parallax relief) and here (plane -> screen,
// for every overlay and pointer), so lines and labels stay glued to the fractal.
//
// Units: "screen half-heights" for both the un-tilted plane and the screen, with y up.
// The fractal image is rendered FRAME times larger than the screen so a tilted view
// never looks past its edge.
export const FRAME = 1.3;

export class View {
  constructor() {
    this.pitch = 0;          // radians, 0 = straight down
    this.azimuth = 0;        // radians, direction the camera leans towards
    this.fov = 22 * Math.PI / 180;   // vertical half-angle
    this.relief = 0;         // height of the fractal relief in plane units
    this._basis();
  }

  set(pitch, azimuth) { this.pitch = pitch; this.azimuth = azimuth; this._basis(); return this; }

  /** Rodrigues rotation of v around the unit in-plane axis a by angle p. */
  _rot(v, a, cp, sp) {
    // v' = v cos + (a x v) sin + a (a . v)(1 - cos)
    const cx = a[1] * v[2] - a[2] * v[1], cy = a[2] * v[0] - a[0] * v[2], cz = a[0] * v[1] - a[1] * v[0];
    const d = a[0] * v[0] + a[1] * v[1] + a[2] * v[2];
    return [v[0] * cp + cx * sp + a[0] * d * (1 - cp), v[1] * cp + cy * sp + a[1] * d * (1 - cp), v[2] * cp + cz * sp + a[2] * d * (1 - cp)];
  }

  _basis() {
    const d = (this.d = 1 / Math.tan(this.fov));
    const a = [Math.cos(this.azimuth), Math.sin(this.azimuth), 0];
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    this.pos = this._rot([0, 0, d], a, cp, sp);
    this.right = this._rot([1, 0, 0], a, cp, sp);
    this.up = this._rot([0, 1, 0], a, cp, sp);
    this.fwd = this._rot([0, 0, -1], a, cp, sp);
  }

  /** Plane point (half-height units) -> screen point (half-height units). */
  toScreen(qx, qy) {
    const vx = qx - this.pos[0], vy = qy - this.pos[1], vz = -this.pos[2];
    const xc = vx * this.right[0] + vy * this.right[1] + vz * this.right[2];
    const yc = vx * this.up[0] + vy * this.up[1] + vz * this.up[2];
    const zc = vx * this.fwd[0] + vy * this.fwd[1] + vz * this.fwd[2];
    const k = this.d / Math.max(1e-6, zc);
    return [xc * k, yc * k];
  }

  /** Screen point (half-height units) -> plane point (half-height units). */
  toPlane(sx, sy) {
    const d = this.d;
    const dx = this.right[0] * sx + this.up[0] * sy + this.fwd[0] * d;
    const dy = this.right[1] * sx + this.up[1] * sy + this.fwd[1] * d;
    const dz = this.right[2] * sx + this.up[2] * sy + this.fwd[2] * d;
    if (dz >= -1e-6) return [sx * 50, sy * 50];       // looking at the horizon: far away
    const t = -this.pos[2] / dz;
    return [this.pos[0] + t * dx, this.pos[1] + t * dy];
  }

  /** Uniform values for the post shader. */
  uniforms(u) {
    u.uCamPos.value.set(...this.pos); u.uCamRight.value.set(...this.right); u.uCamUp.value.set(...this.up); u.uCamFwd.value.set(...this.fwd);
    u.uCamD.value = this.d; u.uRelief.value = this.relief; u.uFrame.value = FRAME;
  }
}
