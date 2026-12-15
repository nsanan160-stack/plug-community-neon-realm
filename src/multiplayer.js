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
    this.roomIntent = { type: 'public' };
    this.roomType = 'public';
    this.callbacks = {};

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
    const place = this.roomType === 'private' ? 'PRIVATE ROOM' : 'PUBLIC LOBBY';
    this.setStatus(`ONLINE · ${count} ${count === 1 ? 'PLAYER' : 'PLAYERS'} · ${place}`);
  }

  connect(heroId, roomIntent = { type: 'public' }, callbacks = {}) {
    if (!this.url) {
      this.setStatus('MULTIPLAYER SERVER NOT CONFIGURED');
      return;
    }
    if (this.socket) return;

    this.roomIntent = roomIntent?.type === 'create'
      ? { type: 'create' }
      : roomIntent?.type === 'join'
        ? { type: 'join', inviteCode: String(roomIntent.inviteCode || '').toUpperCase() }
        : { type: 'public' };
    this.callbacks = callbacks || {};
    this.shuttingDown = false;
    this.setStatus(this.roomIntent.type === 'public'
      ? 'CONNECTING TO PUBLIC LOBBY…'
      : 'CONNECTING TO PRIVATE ROOM…');

    this.socket = io(this.url, {
      path: this.path,
      auth: (callback) => {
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
      this.setStatus('OPENING YOUR ROOM…');
      this.selectRoomAndJoin(heroId);
    });

    this.socket.on('connect_error', () => {
      this.connected = false;
      this.setStatus('RECONNECTING TO COMMUNITY LOBBY…');
    });

    this.socket.on('disconnect', () => {
      this.connected = false;
      this.playerCount = 0;
      this.clearRemotes();
      if (!this.shuttingDown) this.setStatus('CONNECTION LOST · RECONNECTING…');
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
  }

  selectRoomAndJoin(heroId) {
    const socket = this.socket;
    if (!socket?.connected) return;

    const completeRoomSelection = (result, wasCreated = false) => {
      if (!result?.ok) {
        const message = result?.reason || 'Could not enter that room.';
        this.setStatus('ROOM NOT AVAILABLE');
        this.callbacks.onRoomError?.(message);
        this.shuttingDown = true;
        socket.disconnect();
        return;
      }

      this.roomType = result.roomType || 'public';
      if (wasCreated && result.inviteCode) {
        // Keep this room for reconnects; it remains reserved briefly if its members disconnect.
        this.roomIntent = { type: 'join', inviteCode: result.inviteCode };
      }
      this.callbacks.onRoomReady?.({
        type: this.roomType,
        inviteCode: result.inviteCode || this.roomIntent.inviteCode || '',
        created: wasCreated
      });

      const state = this.getPlayerState();
      socket.emit('player:join', {
        heroId,
        position: state.position,
        rotation: state.rotation
      }, (joinResult) => {
        if (!joinResult?.ok) {
          const message = joinResult?.reason || 'Could not join this room.';
          this.setStatus('COULD NOT JOIN ROOM');
          this.callbacks.onRoomError?.(message);
          this.shuttingDown = true;
          socket.disconnect();
          return;
        }
        this.playerCount = joinResult.playerCount || 1;
        this.updateStatus();
      });
    };

    if (this.roomIntent.type === 'create') {
      socket.emit('room:create', {}, (result) => completeRoomSelection(result, true));
    } else if (this.roomIntent.type === 'join') {
      socket.emit('room:join', { inviteCode: this.roomIntent.inviteCode }, (result) => completeRoomSelection(result, false));
    } else {
      socket.emit('room:public', {}, (result) => completeRoomSelection(result, false));
    }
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
