import React, { useEffect, useRef, useState } from 'react';
import { avatarOptions } from '../avatar.js';
import { runwayOpeningMs, runwayPassMs } from '../runway.js';
import { drawAvatar } from './gameMap.js';
import { Avatar } from './QuestWorld.jsx';
import stageUrl from './assets/professional-runway.png';

const shades = ['#da7bff', '#63f3e6', '#ffd170', '#8581ff', '#ff91b7'];
const width = 960;
const height = 540;

function shape(ctx, color, points) {
  ctx.beginPath();
  for (const [x, y] of points) ctx.lineTo(x, y);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

function title(ctx, text, y, size, color) {
  ctx.fillStyle = color;
  ctx.font = `800 ${size}px monospace`;
  ctx.textAlign = 'center';
  ctx.fillText(text, width / 2, y, width - 96);
}

function paintRunway(ctx, lineup, elapsed, finished, background, fashion) {
  const time = Math.max(0, elapsed - runwayOpeningMs);
  const index = Math.floor(time / runwayPassMs);
  const model = elapsed >= runwayOpeningMs && !finished ? lineup[index] : null;
  const phase = time % runwayPassMs / runwayPassMs;
  const light = shades[index % shades.length];
  const backdrop = ctx.createLinearGradient(0, 0, 0, height);
  backdrop.addColorStop(0, '#0e0824');
  backdrop.addColorStop(.7, '#1a1032');
  backdrop.addColorStop(1, '#08091b');
  ctx.fillStyle = backdrop;
  ctx.fillRect(0, 0, width, height);
  if (background.complete && background.naturalWidth) ctx.drawImage(background, 0, 0, width, height);

  for (let i = 0; i < 10; i++) {
    const x = 48 + i * 96;
    const floorX = x + Math.sin(elapsed / 1300 + i) * 220;
    const beam = ctx.createLinearGradient(0, 24, 0, 486);
    beam.addColorStop(0, shades[i % shades.length] + '48');
    beam.addColorStop(1, shades[i % shades.length] + '00');
    shape(ctx, beam, [[x - 7, 26], [x + 7, 26], [floorX + 100, 487], [floorX - 100, 487]]);
    ctx.fillStyle = shades[i % shades.length];
    ctx.fillRect(x - 8, 18, 16, 7);
  }
  ctx.fillStyle = '#0b253eeb';
  ctx.fillRect(309, 24, 342, 64);
  ctx.fillStyle = '#69e4df';
  ctx.fillRect(309, 84, 342, 4);
  title(ctx, 'CAREER QUEST', 48, 13, '#a4c4d6');
  title(ctx, 'DÉFILÉ PROFESSIONNEL', 70, 20, '#f3fbff');

  if (model) {
    const progress = phase < .43 ? phase / .43 : phase < .73 ? 1 : (1 - phase) / .27;
    const pose = phase >= .43 && phase < .73;
    const x = 480 + (phase >= .73 ? (1 - progress) * 42 : 0);
    const y = 287 + progress * 190;
    const scale = 1.15 + progress * 2.3;
    const spotlight = ctx.createRadialGradient(x, y, 20, x, y, 148);
    spotlight.addColorStop(0, light + '65');
    spotlight.addColorStop(1, light + '00');
    ctx.fillStyle = spotlight;
    ctx.fillRect(x - 148, y - 148, 296, 296);
    if (fashion) {
      const size = 120 + progress * 274;
      const actorWidth = size * .75;
      const turn = phase < .43 ? -.15 : pose ? Math.sin((phase - .43) / .30 * Math.PI * 2) * .62 : Math.PI * Math.min(1, (phase - .73) / .12);
      const shadow = ctx.createRadialGradient(x, y, 3, x, y, 22 + progress * 36);
      shadow.addColorStop(0, '#23394b52');
      shadow.addColorStop(1, '#23394b00');
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(1, .23);
      ctx.translate(-x, -y);
      ctx.fillStyle = shadow;
      ctx.fillRect(x - 68, y - 68, 136, 136);
      ctx.restore();
      fashion.renderer.draw(model.avatar, { rotation: turn, time: elapsed, walk: !pose, pose });
      ctx.drawImage(fashion.canvas, x - actorWidth / 2, y - size * .895, actorWidth, size);
    } else {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, scale);
      drawAvatar(ctx, { x: 0, y: 0 }, model.avatar, avatarOptions, elapsed, !pose, pose);
      ctx.restore();
    }
    ctx.fillStyle = '#0b253eeb';
    ctx.fillRect(278, 488, 404, 37);
    title(ctx, model.name, 512, 18, '#eefbff');
    ctx.fillStyle = '#0b253eeb';
    ctx.fillRect(28, 476, 92, 35);
    ctx.fillStyle = '#8aeee1';
    ctx.textAlign = 'left';
    ctx.font = '800 16px monospace';
    ctx.fillText(`${index + 1} / ${lineup.length}`, 44, 500);
    if (pose) {
      for (let i = 0; i < 11; i++) {
        const xSpark = x + Math.sin(i * 14 + elapsed / 300) * 145;
        const ySpark = y - 150 + Math.cos(i * 9 + elapsed / 420) * 100;
        ctx.fillStyle = light;
        ctx.fillRect(xSpark, ySpark, 3, 3);
      }
    }
  } else {
    ctx.fillStyle = '#0b253eeb';
    ctx.fillRect(278, 486, 404, 44);
    title(ctx, elapsed < runwayOpeningMs && !finished ? 'LE DÉFILÉ COMMENCE' : 'BRAVO AUX ÉQUIPES', 514, 19, '#effaff');
  }
  return model?.name || (elapsed < runwayOpeningMs && !finished ? 'Le défilé commence' : 'Bravo aux équipes');
}

function tone(context, bus, frequency, start, length, volume, type) {
  const source = context.createOscillator();
  const gain = context.createGain();
  source.type = type;
  source.frequency.value = frequency;
  gain.gain.setValueAtTime(.001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + .016);
  gain.gain.exponentialRampToValueAtTime(.001, start + length);
  source.connect(gain);
  gain.connect(bus);
  source.start(start);
  source.stop(start + length + .025);
}

function createSound() {
  const context = new AudioContext();
  const stream = context.createMediaStreamDestination();
  const bus = context.createGain();
  bus.gain.value = .45;
  bus.connect(context.destination);
  bus.connect(stream);
  return { context, stream, bus };
}

export function RunwayPlayer({ show, recordable = false }) {
  const canvas = useRef(null);
  const screen = useRef(null);
  const sound = useRef(null);
  const recorder = useRef(null);
  const background = useRef(null);
  const fashion = useRef(null);
  const [soundOn, setSoundOn] = useState(false);
  const [recording, setRecording] = useState(false);
  const [message, setMessage] = useState('');
  const [nowShowing, setNowShowing] = useState('');
  const elapsed = Math.max(0, show.serverTime - show.startedAt);
  const lastElapsed = useRef(elapsed);

  useEffect(() => {
    const stage = new Image();
    stage.src = stageUrl;
    background.current = stage;
    let disposed = false;
    import('./FashionModel.js').then(({ createFashionRenderer }) => {
      if (disposed) return;
      const element = document.createElement('canvas');
      const renderer = createFashionRenderer(element);
      renderer.resize(360, 480);
      fashion.current = { canvas: element, renderer };
    }).catch(() => {}); // The canvas keeps the simpler avatar renderer when WebGL is unavailable.
    return () => {
      disposed = true;
      fashion.current?.renderer.dispose();
      fashion.current = null;
    };
  }, []);

  useEffect(() => {
    const ctx = canvas.current.getContext('2d', { alpha: false });
    if (!ctx) return undefined;
    const startAt = performance.now() - elapsed;
    let frame;
    const render = (time) => {
      const position = Math.max(0, time - startAt);
      lastElapsed.current = position;
      setNowShowing(paintRunway(ctx, show.lineup, position, !show.active, background.current, fashion.current));
      if (show.active) frame = requestAnimationFrame(render);
    };
    render(performance.now());
    return () => cancelAnimationFrame(frame);
  }, [show.lineup, show.active, elapsed]);

  useEffect(() => {
    if (!soundOn || !show.active) return undefined;
    const { context, bus } = sound.current;
    const stepLength = .24;
    const started = context.currentTime - lastElapsed.current / 1000;
    let step = Math.ceil((context.currentTime - started) / stepLength);
    const bass = [55, 55, 65.41, 55, 73.42, 73.42, 65.41, 49];
    const melody = [440, 523.25, 659.25, 587.33, 392, 493.88, 523.25, 392];
    const schedule = () => {
      while (started + step * stepLength < context.currentTime + .135) {
        const at = Math.max(context.currentTime + .006, started + step * stepLength);
        if (step % 2 === 0) tone(context, bus, bass[Math.floor(step / 2) % bass.length], at, .2, .43, 'triangle');
        tone(context, bus, melody[step % melody.length], at, .1, step % 4 === 0 ? .16 : .07, 'sine');
        if (step % 4 === 2) tone(context, bus, 115, at, .075, .22, 'square');
        step++;
      }
    };
    schedule();
    const timer = setInterval(schedule, 70);
    return () => clearInterval(timer);
  }, [show.startedAt, show.active, soundOn]);

  useEffect(() => () => {
    if (recorder.current?.state === 'recording') recorder.current.stop();
    sound.current?.context.close().catch(() => {});
  }, []);

  useEffect(() => {
    if (!show.active && recorder.current?.state === 'recording') recorder.current.stop();
  }, [show.active]);

  const enableSound = async () => {
    sound.current ||= createSound();
    await sound.current.context.resume();
    setSoundOn(true);
  };
  const toggleSound = async () => {
    try {
      if (soundOn) {
        setSoundOn(false);
        await sound.current.context.suspend();
      } else await enableSound();
    } catch { setMessage('Le son n’est pas disponible sur cet appareil.'); }
  };
  const record = async () => {
    if (recorder.current?.state === 'recording') {
      recorder.current.stop();
      return;
    }
    let video;
    try {
      if (typeof MediaRecorder !== 'function' || !canvas.current.captureStream) throw new Error('Enregistrement vidéo indisponible.');
      video = canvas.current.captureStream(30);
      try {
        await enableSound();
        sound.current.stream.stream.getAudioTracks().forEach((track) => video.addTrack(track));
      } catch { setMessage('Enregistrement vidéo sans piste audio.'); }
      const mimeType = ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'].find((type) => MediaRecorder.isTypeSupported(type));
      const capture = new MediaRecorder(video, mimeType ? { mimeType } : undefined);
      const data = [];
      capture.ondataavailable = (event) => { if (event.data.size) data.push(event.data); };
      capture.onstop = () => {
        video.getVideoTracks().forEach((track) => track.stop());
        setRecording(false);
        if (!data.length) return;
        const url = URL.createObjectURL(new Blob(data, { type: capture.mimeType }));
        const link = document.createElement('a');
        link.href = url;
        link.download = capture.mimeType.includes('mp4') ? 'career-quest-runway.mp4' : 'career-quest-runway.webm';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      };
      capture.onerror = () => { setMessage('L’enregistrement a été interrompu.'); setRecording(false); };
      capture.start();
      recorder.current = capture;
      setRecording(true);
    } catch {
      video?.getVideoTracks().forEach((track) => track.stop());
      setMessage('Ce navigateur ne permet pas d’enregistrer le défilé.');
    }
  };
  const fullscreen = async () => {
    try {
      if (document.fullscreenElement === screen.current) await document.exitFullscreen();
      else await screen.current.requestFullscreen();
    } catch { setMessage('Le plein écran est indisponible.'); }
  };
  return <section className="runway-player" ref={screen}>
    <div className="runway-toolbar">
      <strong><i className={show.active ? 'runway-live' : ''} />{show.active ? 'DÉFILÉ EN DIRECT' : 'DÉFILÉ TERMINÉ'}</strong>
      <div className="inline-actions">
        <button className="btn btn-ghost btn-small" onClick={toggleSound} disabled={!show.active || recording}>{soundOn ? 'Couper la musique' : 'Activer la musique'}</button>
        {recordable && <button className="btn btn-ghost btn-small" onClick={record} disabled={!show.active && !recording}>{recording ? 'Arrêter et télécharger' : 'Enregistrer la vidéo'}</button>}
        <button className="btn btn-ghost btn-small" onClick={fullscreen}>Plein écran</button>
      </div>
    </div>
    <canvas ref={canvas} width={width} height={height} aria-label="Défilé des personnages de Career Quest" />
    <div className="runway-caption" role="status">{nowShowing}{message && <small>{message}</small>}</div>
  </section>;
}

export function RunwayAdmin({ state, action }) {
  const [busy, setBusy] = useState(false);
  const show = state.runway;
  const lineup = show?.lineup || state.runwayCandidates || [];
  const run = async (url) => {
    setBusy(true);
    try { await action(url, { method: 'POST' }); }
    catch { /* message affiché dans le tableau de bord */ }
    finally { setBusy(false); }
  };
  return <section className="admin-panel runway-admin">
    <h2>Défilé des équipes</h2>
    <p>Lancez le défilé pour le diffuser sur les écrans des équipes. Vous pouvez aussi le projeter en plein écran.</p>
    <div className="inline-actions">
      <button className="btn btn-primary" onClick={() => run('/api/admin/runway/start')} disabled={busy || show?.active || !state.runwayCandidates?.length || Boolean(state.podium)}>{show ? 'Relancer le défilé' : 'Lancer le défilé'}</button>
      {show?.active && <button className="btn btn-ghost" onClick={() => run('/api/admin/runway/stop')} disabled={busy}>Arrêter le direct</button>}
    </div>
    {show && <RunwayPlayer show={show} recordable />}
    <div className="runway-lineup">
      {lineup.map((model) => <RunwayRating key={model.id} model={model} score={state.runwayMarks?.[model.id]}
        action={action} disabled={!show || Boolean(state.podium) || !state.groups.some(({ id }) => id === model.id)} />)}
      {!lineup.length && <p>Les personnages apparaîtront ici après la création des avatars.</p>}
    </div>
  </section>;
}

function RunwayRating({ model, score, action, disabled }) {
  const [mark, setMark] = useState(null);
  const [busy, setBusy] = useState(false);
  const value = mark ?? score ?? '';
  const rate = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      await action(`/api/admin/runway/${model.id}/rate`, { method: 'POST', body: { score: Number(value) } });
      setMark(null);
    } catch { /* message affiché dans le tableau de bord */ }
    finally { setBusy(false); }
  };
  return <article className="runway-rating">
    <Avatar value={model.avatar} size="small" />
    <div><b>{model.name}</b><small>{score === undefined ? 'À noter' : `${score}/10 ajouté au score`}</small></div>
    <form onSubmit={rate} className="inline-actions"><label>
      <input className="input" type="number" value={value} onChange={(event) => setMark(event.target.value)} min="0" max="10" step="1" required disabled={busy || disabled} aria-label={`Note sur 10 pour ${model.name}`} />
      <span aria-hidden="true">/10</span>
    </label><button className="btn btn-primary btn-small" disabled={busy || disabled || value === '' || Number(value) === score}>Noter</button></form>
  </article>;
}
