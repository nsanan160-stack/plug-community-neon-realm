import { io } from 'socket.io-client';
import { createHero, disposeHero } from './characters.js';

export class Multiplayer {
  constructor(scene, statusElement, getPlayerState) {
    this.scene = scene; this.statusElement = statusElement; this.getPlayerState = getPlayerState;
    this.socket = null; this.remote = new Map(); this.connected = false; this.lastSent = 0;
    this.url = import.meta.env.VITE_MULTIPLAYER_URL || '';
    this.setStatus(this.url ? 'CONNECTING TO COMMUNITY SERVER…' : 'SOLO MODE · MULTIPLAYER SERVER NOT CONFIGURED');
  }
  setStatus(text) { if (this.statusElement) this.statusElement.textContent = text; }
  connect(heroId) {
    if (!this.url || this.socket) return;
    this.socket = io(this.url, { transports: ['websocket', 'polling'], timeout: 7000, reconnectionAttempts: 3 });
    this.socket.on('connect', () => {
      this.connected = true; this.setStatus('ONLINE · COMMUNITY REALM');
      const p = this.getPlayerState();
      this.socket.emit('player:join', { heroId, position: p.position, rotation: p.rotation });
    });
    this.socket.on('connect_error', () => this.setStatus('SERVER UNAVAILABLE · PLAYING SOLO'));
    this.socket.on('disconnect', () => { this.connected = false; this.setStatus('OFFLINE · PLAYING SOLO'); });
    this.socket.on('players:current', (players) => players.forEach((p) => this.addRemote(p)));
    this.socket.on('player:joined', (p) => this.addRemote(p));
    this.socket.on('player:moved', (p) => {
      const remote = this.remote.get(p.id);
      if (!remote) { this.addRemote(p); return; }
      remote.targetPosition.set(p.position.x, p.position.y, p.position.z);
      remote.targetRotation = p.rotation || 0;
    });
    this.socket.on('player:left', ({ id }) => this.removeRemote(id));
  }
  addRemote(p) {
    if (!p?.id || this.remote.has(p.id)) return;
    const hero = createHero(p.heroId || 'natalisko', true);
    hero.position.set(p.position?.x || 0, p.position?.y || 0, p.position?.z || 0);
    this.scene.add(hero);
    this.remote.set(p.id, { hero, targetPosition: hero.position.clone(), targetRotation: p.rotation || 0 });
  }
  removeRemote(id) {
    const remote = this.remote.get(id); if (!remote) return;
    this.scene.remove(remote.hero);
    disposeHero(remote.hero);
    this.remote.delete(id);
  }
  update(delta, heroId) {
    if (this.connected && this.socket && this.socket.connected) {
      this.lastSent += delta;
      if (this.lastSent > 0.08) {
        this.lastSent = 0; const p = this.getPlayerState();
        this.socket.emit('player:update', { heroId, position: p.position, rotation: p.rotation });
      }
    }
    for (const remote of this.remote.values()) {
      remote.hero.position.lerp(remote.targetPosition, Math.min(1, delta * 12));
      let difference = remote.targetRotation - remote.hero.rotation.y;
      difference = Math.atan2(Math.sin(difference), Math.cos(difference));
      remote.hero.rotation.y += difference * Math.min(1, delta * 10);
    }
  }
  disconnect() {
    this.socket?.disconnect();
    this.socket = null;
    this.connected = false;
    // Clear remote meshes as well as the socket so returning to the title and
    // rejoining cannot leave ghost avatars from the previous session.
    for (const id of [...this.remote.keys()]) this.removeRemote(id);
    this.setStatus(this.url ? 'OFFLINE · PLAYING SOLO' : 'SOLO MODE · MULTIPLAYER SERVER NOT CONFIGURED');
  }
}
