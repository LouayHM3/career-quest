import React, { useEffect, useRef, useState } from 'react';
import { avatarOptions, defaultAvatar } from '../avatar.js';
import { canWalk, getStations, mapSize, renderRoom, roomInfo, routeTo, spawn } from './gameMap.js';

const movement = {
  arrowup: [0, -1], z: [0, -1], w: [0, -1],
  arrowdown: [0, 1], s: [0, 1],
  arrowleft: [-1, 0], q: [-1, 0], a: [-1, 0],
  arrowright: [1, 0], d: [1, 0]
};
const pad = [['arrowup', '↑', 'Avancer'], ['arrowleft', '←', 'Aller à gauche'], ['arrowdown', '↓', 'Reculer'], ['arrowright', '→', 'Aller à droite']];

function closestStation(stations, position) {
  return stations.find(({ x, y }) => Math.hypot(position.x - x, position.y - y) <= 49);
}

export { roomInfo };

export function GameRoom({ kind, avatar, topics, active, onInteract }) {
  const canvas = useRef(null);
  const player = useRef({ ...spawn });
  const keys = useRef(new Set());
  const journey = useRef(null);
  const [nearbyId, setNearbyId] = useState(null);
  const [page, setPage] = useState(0);
  const roomCount = kind === 'topics' ? Math.max(1, Math.ceil(topics.length / 8)) : 1;
  const currentPage = Math.min(page, roomCount - 1);
  const stations = getStations(kind, topics, currentPage);
  const nearby = stations.find((station) => station.id === nearbyId);
  const config = useRef(null);
  useEffect(() => { config.current = { kind, avatar, active, stations, onInteract }; }, [kind, avatar, active, stations, onInteract]);

  useEffect(() => {
    const ctx = canvas.current.getContext('2d', { alpha: false });
    if (!ctx) return undefined;
    let frame = 0;
    let previous = 0;
    let lastNearby = null;
    let lastScene = null;
    let wasWalking = false;
    let lastX;
    let lastY;
    const loop = (tick) => {
      const settings = config.current;
      const position = player.current;
      const distance = Math.min(tick - previous, 35) * .23;
      previous = tick;
      let dx = 0, dy = 0;
      const route = journey.current;

      if (settings.active && keys.current.size) {
        journey.current = null;
        for (const key of keys.current) {
          dx += movement[key][0];
          dy += movement[key][1];
        }
      } else if (settings.active && route?.steps.length) {
        dx = route.steps[0].x - position.x;
        dy = route.steps[0].y - position.y;
        if (Math.hypot(dx, dy) <= distance) route.steps.shift();
      }

      const length = Math.hypot(dx, dy);
      if (length > 0) {
        const stride = route && !keys.current.size ? Math.min(length, distance) : distance;
        const x = position.x + dx / length * stride;
        const y = position.y + dy / length * stride;
        if (canWalk(x, position.y, settings.stations)) position.x = x;
        if (canWalk(position.x, y, settings.stations)) position.y = y;
      }

      const station = closestStation(settings.stations, position);
      if (settings.active && journey.current && !journey.current.steps.length) {
        const destination = journey.current.stationId;
        journey.current = null;
        if (station && station.id === destination) settings.onInteract(station.id);
      }
      if (lastNearby !== (station?.id ?? null)) {
        lastNearby = station?.id ?? null;
        setNearbyId(lastNearby);
      }
      const walking = length > 0;
      if (walking || wasWalking || lastScene !== settings || position.x !== lastX || position.y !== lastY) {
        renderRoom(ctx, settings.kind, settings.stations, position, settings.avatar || defaultAvatar, avatarOptions, station?.id, tick, walking);
        lastScene = settings;
        lastX = position.x;
        lastY = position.y;
      }
      wasWalking = walking;
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    const start = (event) => {
      if (!active || event.ctrlKey || event.altKey || event.metaKey) return;
      const key = event.key.toLowerCase();
      if (movement[key]) {
        event.preventDefault();
        keys.current.add(key);
      } else if (key === 'e' && !event.repeat) {
        const station = closestStation(config.current.stations, player.current);
        if (station) onInteract(station.id);
      }
    };
    const stop = (event) => keys.current.delete(event.key.toLowerCase());
    const clear = () => keys.current.clear();
    window.addEventListener('keydown', start);
    window.addEventListener('keyup', stop);
    window.addEventListener('blur', clear);
    if (!active) { clear(); journey.current = null; }
    return () => {
      window.removeEventListener('keydown', start);
      window.removeEventListener('keyup', stop);
      window.removeEventListener('blur', clear);
    };
  }, [active, onInteract]);

  const go = (target, stationId = null) => {
    if (!active) return;
    if (stationId !== null && closestStation(stations, player.current)?.id === stationId) {
      onInteract(stationId);
      return;
    }
    keys.current.clear();
    const path = routeTo(player.current, target, stations);
    if (path.length) journey.current = { steps: path, stationId };
  };
  const moveTo = (event) => {
    const frame = event.currentTarget.getBoundingClientRect();
    go({ x: (event.clientX - frame.left) / frame.width * mapSize.width, y: (event.clientY - frame.top) / frame.height * mapSize.height });
  };
  const changePage = (nextPage) => {
    player.current = { ...spawn };
    keys.current.clear();
    journey.current = null;
    setNearbyId(null);
    setPage(nextPage);
  };
  return <div className="game-room">
    <div className="game-map" role="region" aria-label={roomInfo[kind][0]}>
      <canvas ref={canvas} width={mapSize.width} height={mapSize.height} onClick={moveTo} aria-hidden="true" />
      {stations.map((station) => <button key={station.id} type="button" className={`game-marker ${station.id === nearbyId ? 'nearby' : ''}`}
        style={{ left: `${station.x / mapSize.width * 100}%`, top: `${(station.y - 82) / mapSize.height * 100}%` }}
        disabled={!active} onClick={() => go({ x: station.x, y: station.y + 12 }, station.id)}
      >{station.name}{station.taken && <span aria-label=" réservé"> · ⛓</span>}</button>)}
      {nearby && active && <button className="game-interact" onClick={() => onInteract(nearby.id)}><kbd>E</kbd> {roomInfo[kind][2]}</button>}
    </div>
    <div className="game-controls">
      <div className="game-pad" aria-label="Déplacement">{pad.map(([key, arrow, label]) => <button key={key} aria-label={label} disabled={!active}
        onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); keys.current.add(key); }}
        onPointerUp={() => keys.current.delete(key)} onLostPointerCapture={() => keys.current.delete(key)}
        onClick={(event) => {
          if (event.detail !== 0) return;
          const [dx, dy] = movement[key];
          const { x, y } = player.current;
          if (canWalk(x + dx * 14, y + dy * 14, stations)) {
            player.current = { x: x + dx * 14, y: y + dy * 14 };
            setNearbyId(closestStation(stations, player.current)?.id ?? null);
          }
        }}
      >{arrow}</button>)}</div>
      <span className="game-key-guide"><kbd>↑↓←→</kbd> ou <kbd>ZQSD</kbd> Se déplacer <kbd>E</kbd> Interagir</span>
      {roomCount > 1 && <div className="game-pages">
        <button disabled={currentPage === 0 || !active} onClick={() => changePage(currentPage - 1)} aria-label="Salle précédente">‹</button>
        <span>{currentPage + 1}/{roomCount}</span>
        <button disabled={currentPage + 1 === roomCount || !active} onClick={() => changePage(currentPage + 1)} aria-label="Salle suivante">›</button>
      </div>}
    </div>
  </div>;
}

export function GameDialog({ open, title, onClose, children, className = '' }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return <dialog ref={ref} className={`game-dialog ${className}`} aria-label={title}
    onCancel={(event) => { event.preventDefault(); onClose(); }} aria-modal="true">
    <div className="game-dialog-bar"><b>{title}</b><button onClick={onClose} aria-label="Fermer et reprendre le jeu">✕</button></div>
    <div className="game-dialog-body">{children}</div>
  </dialog>;
}
