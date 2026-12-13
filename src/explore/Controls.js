// Pointer, wheel, touch and keyboard input. The Experience decides what the
// input means in the current section; this module only normalises it.
export class Controls {
  constructor(el, handlers) {
    this.el = el; this.h = handlers;
    this.pointers = new Map();
    this.cursor = { x: -1e4, y: -1e4, inside: false };
    this.dragging = false; this.dragMoved = false;
    this.lastTap = 0; this.pinchDist = 0;
    this._bind();
  }
  _bind() {
    const el = this.el;
    el.style.touchAction = 'pan-y';
    el.addEventListener('pointermove', (e) => {
      this.cursor.x = e.clientX; this.cursor.y = e.clientY; this.cursor.inside = true; this.cursor.touch = e.pointerType === 'touch';
      const p = this.pointers.get(e.pointerId);
      if (p) {
        const dx = e.clientX - p.x, dy = e.clientY - p.y;
        p.x = e.clientX; p.y = e.clientY;
        if (this.pointers.size === 1) {
          if (Math.abs(dx) + Math.abs(dy) > 0) this.dragMoved = true;
          this.h.onDrag?.(dx, dy, e);
        } else if (this.pointers.size === 2) {
          const [a, b] = [...this.pointers.values()];
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (this.pinchDist > 0) this.h.onPinch?.(d / this.pinchDist, (a.x + b.x) / 2, (a.y + b.y) / 2);
          this.pinchDist = d;
        }
      }
      this.h.onMove?.(e.clientX, e.clientY);
    });
    el.addEventListener('pointerdown', (e) => {
      this.h.onGesture?.();
      this.cursor.touch = e.pointerType === 'touch';
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now() });
      this.dragging = true; this.dragMoved = false;
      if (this.pointers.size === 2) { const [a, b] = [...this.pointers.values()]; this.pinchDist = Math.hypot(a.x - b.x, a.y - b.y); }
      this.h.onDown?.(e.clientX, e.clientY, e);
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    });
    const up = (e) => {
      const p = this.pointers.get(e.pointerId);
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinchDist = 0;
      if (this.pointers.size === 0) this.dragging = false;
      if (p && !this.dragMoved && performance.now() - p.t < 350) {
        const now = performance.now();
        if (now - this.lastTap < 320) { this.h.onDoubleTap?.(e.clientX, e.clientY); this.lastTap = 0; }
        else { this.lastTap = now; this.h.onTap?.(e.clientX, e.clientY, e); }
      }
      this.h.onUp?.(e);
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', () => { this.cursor.inside = false; this.h.onLeave?.(); });
    el.addEventListener('wheel', (e) => { this.h.onGesture?.(); if (this.h.onWheel?.(e.deltaY, e.clientX, e.clientY, e)) e.preventDefault(); }, { passive: false });
    window.addEventListener('keydown', (e) => { this.h.onGesture?.(); this.h.onKey?.(e); });
  }
}
