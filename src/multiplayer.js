import { io } from 'socket.io-client';
import { createHero, animateHero, disposeHero } from './characters.js';

export class Multiplayer {
  constructor(scene, statusElement, getPlayerState) {
    this.scene = scene;
    this.statusElement = statusElement;
    this.getPlayerState = getPlayerState;
    this.socket = null;
    this.remote = new Map();
    this.connected = false;
    this.lastSent = 0;
    this.playerCount = 0;
    this.shuttingDown = false;

    // Connect to the single persistent Socket.IO host configured at deployment.
    this.url = import.meta.env.VITE_MULTIPLAYER_URL || '';
    this.path = '/socket.io';
    this.setStatus(this.url ? 'COMMUNITY LOBBY · CONNECT WHEN YOU ENTER' : 'MULTIPLAYER SERVER NOT CONFIGURED');
  }

  setStatus(text) {
    if (this.statusElement) this.statusElement.textContent = text;
  }

  updateStatus() {
    if (!this.connected) return;
    const count = this.playerCount;
    this.setStatus(`ONLINE · ${count} ${count === 1 ? 'PLAYER' : 'PLAYERS'} IN LOBBY`);
  }

  connect(heroId) {
    if (!this.url) {
      this.setStatus('MULTIPLAYER SERVER NOT CONFIGURED');
      return;
    }
    if (this.socket) return;
    this.shuttingDown = false;
    this.setStatus('CONNECTING TO COMMUNITY LOBBY…');

    this.socket = io(this.url, {
      path: this.path,
      auth: (callback) => {
        // Every initial connection and reconnect gets a fresh, single-use ticket.
        fetch('/api/multiplayer-ticket', {
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store'
        })
          .then((response) => {
            if (!response.ok) throw new Error('Ticket request rejected');
            return response.json();
          })
          .then(({ ticket }) => callback({ ticket }))
          .catch(() => {
            this.setStatus('SECURE LOBBY UNAVAILABLE · RETRYING…');
            callback({ ticket: '' });
          });
      },
      transports: ['websocket'],
      timeout: 10000,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      randomizationFactor: 0.35
    });

    this.socket.on('connect', () => {
      this.connected = true;
      this.lastSent = 0;
      this.setStatus('JOINING COMMUNITY LOBBY…');
      const player = this.getPlayerState();
      this.socket.emit('player:join', {
        heroId,
        position: player.position,
        rotation: player.rotation
      }, (result) => {
        if (!result?.ok) {
          this.setStatus(result?.reason || 'COULD NOT JOIN COMMUNITY LOBBY');
          return;
        }
        this.playerCount = result.playerCount || 1;
        this.updateStatus();
      });
    });

    this.socket.on('connect_error', () => {
      this.connected = false;
      this.setStatus('RECONNECTING TO COMMUNITY LOBBY…');
    });

    this.socket.on('disconnect', (reason) => {
      this.connected = false;
      this.playerCount = 0;
      this.clearRemotes();
      if (!this.shuttingDown) {
        this.setStatus('CONNECTION LOST · RECONNECTING…');
      }
    });

    this.socket.on('players:current', (players = []) => {
      this.clearRemotes();
      players.forEach((player) => this.addRemote(player));
    });

    this.socket.on('players:count', (count) => {
      this.playerCount = Number.isFinite(count) ? count : this.playerCount;
      this.updateStatus();
    });

    this.socket.on('player:joined', (player) => this.addRemote(player));

    this.socket.on('player:moved', (player) => {
      const remote = this.remote.get(player?.id);
      if (!remote || !player.position) {
        if (player?.id && player?.position) this.addRemote(player);
        return;
      }
      remote.targetPosition.set(
        Number(player.position.x) || 0,
        Number(player.position.y) || 0,
        Number(player.position.z) || 0
      );
      remote.targetRotation = Number(player.rotation) || 0;
    });

    this.socket.on('player:left', ({ id } = {}) => this.removeRemote(id));

    this.socket.on('lobby:full', () => {
      this.setStatus('COMMUNITY LOBBY IS FULL');
    });
  }

  addRemote(player) {
    if (!player?.id || this.remote.has(player.id)) return;
    const hero = createHero(player.heroId || 'natalisko', true);
    hero.position.set(
      Number(player.position?.x) || 0,
      Number(player.position?.y) || 0,
      Number(player.position?.z) || 0
    );
    hero.rotation.y = Number(player.rotation) || 0;
    this.scene.add(hero);
    this.remote.set(player.id, {
      hero,
      targetPosition: hero.position.clone(),
      previousPosition: hero.position.clone(),
      targetRotation: hero.rotation.y
    });
  }

  removeRemote(id) {
    const remote = this.remote.get(id);
    if (!remote) return;
    this.scene.remove(remote.hero);
    disposeHero(remote.hero);
    this.remote.delete(id);
  }

  clearRemotes() {
    for (const id of [...this.remote.keys()]) this.removeRemote(id);
  }

  update(delta, heroId) {
    if (this.connected && this.socket?.connected) {
      this.lastSent += delta;
      if (this.lastSent >= 0.08) {
        this.lastSent = 0;
        const player = this.getPlayerState();
        this.socket.emit('player:update', {
          heroId,
          position: player.position,
          rotation: player.rotation
        });
      }
    }

    const alpha = 1 - Math.exp(-12 * delta);
    for (const remote of this.remote.values()) {
      remote.previousPosition.copy(remote.hero.position);
      remote.hero.position.lerp(remote.targetPosition, alpha);
      const travelled = remote.previousPosition.distanceTo(remote.hero.position);
      const remoteSpeed = delta > 0 ? travelled / delta : 0;
      let difference = remote.targetRotation - remote.hero.rotation.y;
      difference = Math.atan2(Math.sin(difference), Math.cos(difference));
      remote.hero.rotation.y += difference * (1 - Math.exp(-10 * delta));
      animateHero(remote.hero, delta, remoteSpeed, false);
    }
  }

  disconnect() {
    this.shuttingDown = true;
    this.socket?.disconnect();
    this.socket = null;
    this.connected = false;
    this.playerCount = 0;
    this.clearRemotes();
    this.setStatus(this.url ? 'COMMUNITY LOBBY · DISCONNECTED' : 'MULTIPLAYER SERVER NOT CONFIGURED');
    this.shuttingDown = false;
  }
}
