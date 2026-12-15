export class Controls {
  constructor(canvas, mobileRoot) {
    this.keys = new Set();
    this.touch = { x: 0, y: 0, active: false };
    this.jumpQueued = false;
    this.abilityQueued = false;
    this.interactQueued = false;
    this.dragging = false;
    this.lastPointer = { x: 0, y: 0 };
    this.cameraYaw = 0;
    this.cameraPitch = 0.23;
    this.cameraDistance = 7.2;
    this.sensitivity = 1;
    this.canvas = canvas;
    this.mobileRoot = mobileRoot;
    this.bind();
  }

  bind() {
    window.addEventListener('keydown', (e) => {
      const key = e.key.toLowerCase();
      if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) e.preventDefault();
      this.keys.add(key);
      if (key === ' ') this.jumpQueued = true;
      if (key === 'q') this.abilityQueued = true;
      if (key === 'e') this.interactQueued = true;
      if (key === 'escape') window.dispatchEvent(new Event('plug-pause'));
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => this.keys.clear());

    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') return;
      this.dragging = true; this.lastPointer.x = e.clientX; this.lastPointer.y = e.clientY;
      this.canvas.setPointerCapture?.(e.pointerId);
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastPointer.x;
      const dy = e.clientY - this.lastPointer.y;
      this.cameraYaw -= dx * 0.006 * this.sensitivity;
      this.cameraPitch = Math.max(-0.05, Math.min(0.72, this.cameraPitch + dy * 0.004 * this.sensitivity));
      this.lastPointer.x = e.clientX; this.lastPointer.y = e.clientY;
    });
    const endDrag = () => { this.dragging = false; };
    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);
    this.canvas.addEventListener('wheel', (e) => {
      this.cameraDistance = Math.max(4.2, Math.min(12, this.cameraDistance + Math.sign(e.deltaY) * 0.45));
    }, { passive: true });

    const zone = document.getElementById('stick-zone');
    const knob = document.getElementById('stick-knob');
    let pointerId = null;
    const updateStick = (e) => {
      const rect = zone.getBoundingClientRect();
      const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
      const dx = e.clientX - cx, dy = e.clientY - cy;
      const max = rect.width * 0.34;
      const len = Math.hypot(dx, dy) || 1;
      const nx = dx / Math.max(max, len) * Math.min(1, len / max);
      const ny = dy / Math.max(max, len) * Math.min(1, len / max);
      this.touch.x = nx; this.touch.y = ny; this.touch.active = true;
      knob.style.transform = `translate(${nx * max}px, ${ny * max}px)`;
    };
    zone.addEventListener('pointerdown', (e) => { pointerId = e.pointerId; zone.setPointerCapture(e.pointerId); updateStick(e); });
    zone.addEventListener('pointermove', (e) => { if (e.pointerId === pointerId) updateStick(e); });
    const releaseStick = (e) => {
      if (e.pointerId !== pointerId) return;
      pointerId = null; this.touch.x = 0; this.touch.y = 0; this.touch.active = false;
      knob.style.transform = 'translate(0, 0)';
    };
    zone.addEventListener('pointerup', releaseStick); zone.addEventListener('pointercancel', releaseStick);

    document.getElementById('mobile-jump').addEventListener('click', () => { this.jumpQueued = true; });
    document.getElementById('mobile-ability').addEventListener('click', () => { this.abilityQueued = true; });
    document.getElementById('mobile-interact').addEventListener('click', () => { this.interactQueued = true; });
  }

  movement() {
    let x = (this.keys.has('d') || this.keys.has('arrowright') ? 1 : 0) - (this.keys.has('a') || this.keys.has('arrowleft') ? 1 : 0);
    let y = (this.keys.has('s') || this.keys.has('arrowdown') ? 1 : 0) - (this.keys.has('w') || this.keys.has('arrowup') ? 1 : 0);
    x += this.touch.x; y += this.touch.y;
    const length = Math.hypot(x, y);
    if (length > 1) { x /= length; y /= length; }
    return { x, y, moving: Math.hypot(x, y) > 0.12 };
  }

  consume(name) {
    const key = `${name}Queued`;
    const result = Boolean(this[key]); this[key] = false; return result;
  }
}
