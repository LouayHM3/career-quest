import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { avatarOptions, avatarWithDefaults } from '../avatar.js';
import { drawAvatar } from './gameMap.js';
const FashionPreview = lazy(() => import('./FashionPreview.jsx'));

export function Avatar({ value, size = 'regular', walking = false }) {
  const canvas = useRef(null);
  useEffect(() => {
    const ctx = canvas.current.getContext('2d');
    if (!ctx) return undefined;
    const avatar = avatarWithDefaults(value);
    let frame;
    const draw = (time) => {
      ctx.clearRect(0, 0, 120, 145);
      ctx.save();
      ctx.translate(60, 126);
      ctx.scale(1.72, 1.72);
      drawAvatar(ctx, { x: 0, y: 0 }, avatar, avatarOptions, time, walking, !walking);
      ctx.restore();
      if (walking) frame = requestAnimationFrame(draw);
    };
    draw(0);
    return () => cancelAnimationFrame(frame);
  }, [value, walking]);
  return <canvas ref={canvas} width="120" height="145" className={`quest-avatar avatar-${size}`} aria-hidden="true" />;
}

const fields = { body: 'Silhouette', hair: 'Coiffure', skin: 'Couleur de peau', suit: 'Couleur de la tenue', accessory: 'Accessoires',
  outfit: 'Tenue', hairColor: 'Couleur des cheveux', makeup: 'Look maquillage', shoes: 'Chaussures', pose: 'Pose sur le podium',
  gender: 'Personnage', eyeColor: 'Couleur des yeux', brows: 'Sourcils', facialHair: 'Barbe et moustache',
  lipColor: 'Lèvres', eyeMakeup: 'Maquillage des yeux', cheeks: 'Joues' };
const tones = {
  skin: ['Claire', 'Dorée', 'Brune', 'Foncée', 'Abricot', 'Caramel'],
  suit: ['Violet', 'Vert', 'Corail', 'Bleu', 'Fuchsia', 'Nuit', 'Doré', 'Perle'],
  hairColor: ['Noir', 'Châtain', 'Blond', 'Cuivré', 'Lavande', 'Argent'],
  eyeColor: ['Marron', 'Bleu', 'Vert', 'Noisette', 'Gris']
};
const categories = [
  ['Personnage', ['gender', 'body', 'skin']], ['Tenues', ['outfit', 'suit', 'shoes']], ['Coiffure', ['hair', 'hairColor', 'facialHair']],
  ['Visage', ['eyeColor', 'brows']], ['Maquillage', ['makeup', 'lipColor', 'eyeMakeup', 'cheeks']], ['Finitions', ['accessory', 'pose']]
];
const collections = [
  { name: 'Entretien', outfit: 3, suit: 5, shoes: 0, accessory: 3 },
  { name: 'Premier jour', outfit: 1, suit: 7, shoes: 2, accessory: 7 },
  { name: 'Présentation', outfit: 4, suit: 3, shoes: 3, accessory: 6 }
];

export function AvatarEditor({ value, onChange, previewVisible }) {
  const [category, setCategory] = useState(0);
  const [walking, setWalking] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [view, setView] = useState('auto');
  const avatar = avatarWithDefaults(value);
  const closeUp = !walking && (view === 'face' || (view === 'auto' && [2, 3, 4].includes(category)));
  return <div className="avatar-editor dressing fashion-dressing">
    <div className="dressing-mirror">
      {previewVisible && <Suspense fallback={<div className="fashion-preview"><div className="fashion-fallback">Préparation du modèle…</div></div>}>
        <FashionPreview value={avatar} rotation={rotation} walking={walking} closeUp={closeUp} onRotate={(change) => setRotation((value) => value + change)}
          fallback={<Avatar value={avatar} size="large" walking={walking} />} />
      </Suspense>}
      <div className="fashion-view-controls">
        <button type="button" className="btn btn-ghost btn-small" aria-label="Tourner à gauche" onClick={() => setRotation((value) => value - Math.PI / 4)}>↶</button>
        <button type="button" className="btn btn-ghost btn-small" aria-pressed={walking} onClick={() => { setWalking(!walking); setRotation(0); }}>{walking ? 'Voir la pose' : 'Essayer la marche'}</button>
        <button type="button" className="btn btn-ghost btn-small" aria-label="Tourner à droite" onClick={() => setRotation((value) => value + Math.PI / 4)}>↷</button>
        <button type="button" className="btn btn-ghost btn-small" aria-pressed={closeUp} disabled={walking} onClick={() => { setRotation(0); setView(closeUp ? 'full' : 'face'); }}>{closeUp ? 'Plein pied' : 'Zoom visage'}</button>
      </div>
    </div>
    <div className="avatar-options dressing-options">
      <div role="group" aria-label="Looks de départ" className="fashion-presets">{collections.map(({ name, ...look }) =>
        <button type="button" key={name} onClick={() => { setCategory(1); setView('auto'); onChange({ ...avatar, ...look }); }}>{name}</button>
      )}</div>
      <div role="group" aria-label="Étapes du dressing" className="dressing-tabs">{categories.map(([label], index) =>
        <button className="btn btn-ghost btn-small" aria-pressed={category === index} type="button" key={label} onClick={() => { setCategory(index); setView('auto'); setRotation(0); }}><span>{index + 1}</span>{label}</button>
      )}</div>
      {categories[category][1].map((key) => <fieldset key={key} className={`fashion-options-${key}`}>
        <legend>{fields[key]}</legend>
        <div className="dressing-choices">
          {(tones[key] || avatarOptions[key]).map((option, index) => <button type="button" key={option} aria-pressed={avatar[key] === index}
            onClick={() => onChange({ ...avatar, [key]: index })}>
            {tones[key] && <i style={{ backgroundColor: avatarOptions[key][index] }} aria-hidden="true" />}
            {key === 'outfit' && <i className={`outfit-silhouette outfit-silhouette-${index}`} aria-hidden="true" />}
            {option}
          </button>)}
        </div>
      </fieldset>)}
      {category < categories.length - 1 && <button className="btn btn-ghost btn-small fashion-next" type="button" onClick={() => { setCategory(category + 1); setView('auto'); setRotation(0); }}>Suivant · {categories[category + 1][0]} →</button>}
    </div>
  </div>;
}

export function Podium({ groups }) {
  const winners = groups.filter((group) => group.rank === 1);
  return <section className="panel quest-finale">
    <div className="eyebrow">CLASSEMENT FINAL</div>
    <h2>{winners.length > 1 ? 'Équipes gagnantes ex æquo' : 'Équipe gagnante'}</h2>
    <p>{winners.map((group) => group.name).join(' · ')}</p>
    <ol className="quest-podium">{groups.map((group) => <li key={group.id} className={group.rank === 1 ? 'podium-winner' : ''}>
      <Avatar value={group.avatar} size="small" />
      <div><b>{group.rank}. {group.name}</b><span>{group.final} pts</span></div>
    </li>)}</ol>
  </section>;
}
