export const mapSize = { width: 960, height: 540 };
export const spawn = { x: 480, y: 480 };

const palettes = {
  profile: ['#a892ff', '#282951'], topics: ['#66ead0', '#184356'],
  keywords: ['#81ff9c', '#174435'], cv: ['#79d9ff', '#1b3c60'],
  letter: ['#ffb995', '#4b3041'], email: ['#ffd375', '#503c2e'],
  lobby: ['#aebcff', '#282f61'], finale: ['#ffdb80', '#51402d']
};

export const roomInfo = {
  profile: ['Dressing des équipes', 'Approchez-vous du miroir pour composer votre look et choisir votre pose.', 'Ouvrir le dressing'],
  topics: ['Salon des entreprises', 'Explorez les stands et réservez votre sujet PFE.', 'Lire le PFE Book'],
  keywords: ['Laboratoire ATS', 'Rejoignez le terminal pour analyser votre offre.', 'Activer le terminal'],
  cv: ['Salle de numérisation', 'Amenez votre personnage devant le scanner de CV.', 'Examiner le CV'],
  letter: ['Studio de rédaction', 'Approchez-vous du pupitre pour réviser la lettre.', 'Ouvrir la lettre'],
  email: ['Bureau de recrutement', 'Rejoignez le guichet pour remettre votre dossier.', 'Remettre le dossier'],
  lobby: ['Point de rassemblement', 'La prochaine salle s’ouvre au lancement de la mission.', 'Consulter le journal'],
  finale: ['Salle des trophées', 'Approchez-vous de la coupe pour voir les résultats.', 'Voir les gagnants']
};

export function getStations(kind, topics, page) {
  if (kind !== 'topics') {
    return [{ id: kind, kind, x: 480, y: 250, name: roomInfo[kind][2] }];
  }
  return topics.slice(page * 8, page * 8 + 8).map((topic, i) => ({
    id: topic.id, kind, x: 171 + (i % 4) * 206, y: i < 4 ? 238 : 424,
    name: topic.company, brand: topic.brand, taken: Boolean(topic.taken_by_group_id), color: i % 4
  }));
}

export function canWalk(x, y, stations) {
  return x >= 42 && x <= 918 && y >= 152 && y <= 505 &&
    !stations.some((station) => Math.abs(x - station.x) < 70 && y >= station.y - 69 && y < station.y - 9);
}

export function routeTo(position, target, stations) {
  const size = 12;
  const tile = ({ x, y }) => [Math.round(x / size), Math.round(y / size)];
  const start = tile(position);
  const destination = tile(target);
  const key = ([x, y]) => x + y * 81;
  const queue = [start];
  const parent = new Map([[key(start), null]]);
  for (let i = 0; i < queue.length; i++) {
    const point = queue[i];
    if (key(point) === key(destination)) {
      const path = [];
      for (let step = point; parent.get(key(step)); step = parent.get(key(step))) {
        path.unshift({ x: step[0] * size, y: step[1] * size });
      }
      return path;
    }
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      const next = [point[0] + dx, point[1] + dy];
      if (parent.has(key(next)) || !canWalk(next[0] * size, next[1] * size, stations)) continue;
      parent.set(key(next), point);
      queue.push(next);
    }
  }
  return [];
}

function rect(ctx, x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function ellipse(ctx, x, y, w, h, color) {
  ctx.beginPath();
  ctx.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

function polygon(ctx, points, color) {
  ctx.beginPath();
  points.forEach(([x, y]) => ctx.lineTo(x, y));
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

function block(ctx, x, y, width, height, z, face, top, side) {
  rect(ctx, x, y - height, width, height, face);
  polygon(ctx, [[x, y - height], [x + z, y - height - z], [x + width + z, y - height - z], [x + width, y - height]], top);
  polygon(ctx, [[x + width, y - height], [x + width + z, y - height - z], [x + width + z, y - z], [x + width, y]], side);
}

function background(ctx, kind, accent, wall) {
  rect(ctx, 0, 0, 960, 540, '#091020');
  rect(ctx, 28, 36, 904, 116, wall);
  rect(ctx, 28, 139, 904, 13, '#090e20');
  rect(ctx, 28, 150, 904, 372, '#19253e');
  for (let y = 150; y < 522; y += 31) {
    for (let x = 28; x < 932; x += 42) {
      if (((x - 28) / 42 + (y - 150) / 31) % 2 === 0) rect(ctx, x, y, Math.min(42, 932 - x), 31, '#202d47');
      rect(ctx, x, y, 1, 31, '#ffffff0c');
    }
    rect(ctx, 28, y, 904, 1, '#00000048');
  }
  for (let i = 0; i < 7; i++) {
    const x = 64 + i * 131;
    rect(ctx, x, 57, 45, 66, '#0f192f');
    rect(ctx, x + 4, 61, 37, 42, '#0b1329');
    rect(ctx, x + 8, 65, 29, 3, accent);
    for (let j = 0; j < 5; j++) rect(ctx, x + 8 + j * 6, 93 - ((i * 7 + j * 11) % 20), 3, 8, '#597c9b');
    rect(ctx, x + 16, 109, 13, 4, '#304a70');
  }
  rect(ctx, 28, 141, 904, 3, accent + 'a0');
  rect(ctx, 28, 522, 904, 8, '#0b1428');
  rect(ctx, 444, 520, 72, 3, accent);
  rect(ctx, 28, 149, 12, 373, '#091728');
  rect(ctx, 920, 149, 12, 373, '#091728');
  rect(ctx, 436, 155, 88, 365, accent + '0b');
  for (let y = 164; y < 510; y += 25) {
    rect(ctx, 435, y, 2, 11, accent + '48');
    rect(ctx, 525, y, 2, 11, accent + '48');
  }
  if (kind === 'topics') {
    for (const y of [241, 427]) {
      rect(ctx, 47, y, 866, 22, '#67ead01b');
      for (let x = 53; x < 906; x += 21) rect(ctx, x, y + 10, 10, 2, '#b5ffe590');
    }
    return;
  }
  for (const x of [165, 795]) {
    if (kind === 'keywords' || kind === 'cv') {
      for (let i = 0; i < 3; i++) {
        rect(ctx, x - 48, 209 + i * 38, 96, 24, accent + '15');
        rect(ctx, x - 48, 230 + i * 38, 96, 2, accent + '6e');
        rect(ctx, x + 23, 217 + i * 38, 18, 5, accent + '72');
      }
    } else if (kind === 'letter' || kind === 'email') {
      rect(ctx, x - 72, 194, 144, 126, accent + '12');
      for (let y = 203; y < 315; y += 28) {
        rect(ctx, x - 67, y, 134, 17, '#111a329c');
        rect(ctx, x - 61, y + 4, 27, 3, accent + '7a');
      }
    } else if (kind === 'finale') {
      ellipse(ctx, x, 270, 105, 59, '#ffcb2830');
      ellipse(ctx, x, 270, 74, 38, '#ffca2820');
    } else {
      ellipse(ctx, x, 247, 82, 44, accent + '34');
      ellipse(ctx, x, 247, 72, 37, '#212a50');
      rect(ctx, x - 24, 244, 48, 6, accent + 'a0');
      rect(ctx, x - 3, 228, 6, 38, accent + 'a0');
    }
  }
}

function drawStation(ctx, station, accent, selected, options) {
  const { x, y, kind, color, taken, brand } = station;
  const light = kind === 'topics' ? ['#66ead0', '#7cd5ff', '#eaa2ff', '#ffce83'][color] : accent;
  ellipse(ctx, x, y + 4, 73, 16, '#03071480');
  rect(ctx, x - 71, y - 4, 142, 25, selected ? light + '50' : light + '19');
  rect(ctx, x - 71, y + 20, 142, 2, light + (selected ? 'ee' : '5b'));
  block(ctx, x - 61, y - 10, 112, 33, 12, '#24304c', '#465775', '#121c33');
  if (kind === 'topics') {
    block(ctx, x - 51, y - 46, 90, 26, 8, '#172540', light + 'a0', '#111b30');
    rect(ctx, x - 45, y - 66, 78, 12, taken ? '#694f58' : light);
    if (brand) {
      rect(ctx, x - 45, y - 72, 31, 24, brand.color);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 13px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(brand.logo, x - 30, y - 55);
      ctx.save();
      ctx.translate(x + 39, y - 27);
      ctx.scale(.69, .69);
      const variant = brand.variant;
      drawAvatar(ctx, { x: 0, y: 0 }, { body: variant % 3, hair: (variant + 1) % 4, skin: (variant + 1) % 4, suit: (variant + 2) % 4, accessory: variant % 3 }, options, 0, false);
      ctx.restore();
    }
    polygon(ctx, [[x - 26, y - 29], [x, y - 41], [x + 23, y - 34], [x - 3, y - 22]], '#fff1bd');
    polygon(ctx, [[x - 3, y - 22], [x + 23, y - 34], [x + 26, y - 24], [x, y - 13]], '#cf9961');
  } else if (kind === 'profile') {
    ellipse(ctx, x, y - 53, 36, 45, light + '70');
    ellipse(ctx, x, y - 53, 29, 37, '#243158');
    rect(ctx, x - 19, y - 78, 38, 4, light);
    ellipse(ctx, x, y - 49, 13, 19, light + '90');
  } else if (kind === 'finale') {
    polygon(ctx, [[x - 29, y - 81], [x + 29, y - 81], [x + 17, y - 53], [x + 5, y - 47], [x + 5, y - 37], [x + 19, y - 31], [x - 19, y - 31], [x - 5, y - 37], [x - 5, y - 47], [x - 17, y - 53]], light);
  } else if (kind === 'letter' || kind === 'email') {
    block(ctx, x - 31, y - 42, 54, 8, 11, '#b77d6e', '#ffe2b2', '#a26f65');
    rect(ctx, x - 22, y - 49, 36, 3, '#d89854');
    if (kind === 'email') polygon(ctx, [[x - 23, y - 51], [x + 17, y - 51], [x - 5, y - 38]], '#e6ab62');
  } else {
    block(ctx, x - 36, y - 42, 65, 35, 6, '#0d1c33', '#406283', '#121a33');
    rect(ctx, x - 31, y - 72, 55, 25, light + '35');
    for (let i = 0; i < 3; i++) rect(ctx, x - 26, y - 68 + i * 6, 33 - i * 5, 2, light);
  }
}

export function drawAvatar(ctx, player, avatar, options, tick, walking, posing = false) {
  const { x, y } = player;
  const suit = options.suit[avatar.suit];
  const skin = options.skin[avatar.skin];
  const wide = [15, 19, 13][avatar.body];
  const step = walking ? Math.sin(tick / 72) * 5 : 0;
  const shoes = ['#15162a', '#f4ecff', '#986747', '#34304a', '#463332'][avatar.shoes || 0];
  const hairColor = options.hairColor[avatar.hairColor || 0];
  const outfit = avatar.outfit || 0;
  ellipse(ctx, x, y, 24, 8, '#070d22b8');
  ellipse(ctx, x, y + 1, 27, 9, '#78fce345');
  rect(ctx, x - 11, y - 15 + step, 9, 15, '#171a30');
  rect(ctx, x + 3, y - 15 - step, 9, 15, '#252b44');
  rect(ctx, x - 12, y - 4 + step, 11, 4, shoes);
  rect(ctx, x + 3, y - 4 - step, 11, 4, shoes);
  if (outfit === 5) polygon(ctx, [[x - 15, y - 32], [x + 16, y - 32], [x + 31, y - 2], [x - 27, y - 2]], suit);
  block(ctx, x - wide, y - 11, wide * 2, 22, 4, suit, '#b7baf6', '#34315b');
  if (outfit === 1) {
    rect(ctx, x - wide, y - 19, wide * 2, 6, '#1b2340');
    rect(ctx, x - 2, y - 30, 4, 12, '#ececff');
    ellipse(ctx, x, y - 34, 15, 9, suit);
  } else if (outfit === 2 || outfit === 6) {
    polygon(ctx, [[x - 10, y - 26], [x + 13, y - 26], [x + 23, y - 5], [x - 25, y - 5]], suit);
    rect(ctx, x - 10, y - 19, 22, 3, '#ffe5aa');
    rect(ctx, x - 13, y - 10, 3, 3, '#fff1ca');
  } else if (outfit === 3 || outfit === 8) {
    polygon(ctx, [[x - 8, y - 30], [x + 10, y - 30], [x + 1, y - 14]], '#f3efff');
    rect(ctx, x - 5, y - 28, 12, 4, '#191e3d');
  } else if (outfit === 4) {
    rect(ctx, x - wide, y - 28, wide * 2, 3, '#aafff3');
    rect(ctx, x - 4, y - 23, 8, 8, '#294567');
    rect(ctx, x - 2, y - 21, 4, 4, '#c1fff9');
  }
  const pose = posing ? avatar.pose || 0 : -1;
  rect(ctx, x - wide - 4, y - (pose === 2 ? 31 : 25), 7, 15, skin);
  if (pose === 1) polygon(ctx, [[x + wide - 3, y - 26], [x + wide + 8, y - 46], [x + wide + 14, y - 43], [x + wide + 4, y - 19]], skin);
  else rect(ctx, x + wide - 3, y - (pose === 0 ? 20 : 25), 7, pose === 0 ? 9 : 15, skin);
  if ([4, 5, 6].includes(avatar.hair)) {
    rect(ctx, x - 15, y - 54, 7, avatar.hair === 4 ? 28 : 34, hairColor);
    rect(ctx, x + 9, y - 53, 8, avatar.hair === 4 ? 25 : 32, hairColor);
  }
  block(ctx, x - 12, y - 30, 24, 23, 4, skin, skin, '#37253e');
  if (avatar.hair !== 3) {
    rect(ctx, x - 13, y - 54, 26, avatar.hair === 1 ? 9 : 6, hairColor);
    if (avatar.hair === 1) for (let i = 0; i < 4; i++) ellipse(ctx, x - 10 + i * 7, y - 54, 5, 5, hairColor);
    if (avatar.hair === 2 || avatar.hair === 5) rect(ctx, x - 3, y - 61, avatar.hair === 5 ? 13 : 9, 11, hairColor);
  }
  rect(ctx, x - 7, y - 44, 3, 4, '#241d34');
  rect(ctx, x + 5, y - 44, 3, 4, '#241d34');
  const makeup = avatar.makeup || 0;
  if (makeup === 1 || makeup === 4) rect(ctx, x - 4, y - 36, 8, 2, makeup === 4 ? '#ad174f' : '#f681ab');
  if (makeup === 2 || makeup === 5) {
    rect(ctx, x - 10, y - 39, 5, 3, makeup === 2 ? '#dc6371' : '#ffe681');
    rect(ctx, x + 7, y - 39, 5, 3, makeup === 2 ? '#dc6371' : '#ffe681');
  }
  if (makeup === 3) {
    rect(ctx, x - 9, y - 46, 7, 2, '#241d34');
    rect(ctx, x + 4, y - 46, 7, 2, '#241d34');
  }
  if (avatar.accessory === 1) rect(ctx, x - 12, y - 45, 24, 5, '#80ddfb');
  if (avatar.accessory === 2) {
    rect(ctx, x - 16, y - 47, 4, 11, '#c1d7ff');
    rect(ctx, x + 12, y - 47, 4, 11, '#c1d7ff');
  }
  if (avatar.accessory === 3) {
    rect(ctx, x - 11, y - 45, 9, 6, '#171c38');
    rect(ctx, x + 3, y - 45, 9, 6, '#171c38');
    rect(ctx, x - 2, y - 43, 5, 2, '#171c38');
  }
  if (avatar.accessory === 4) rect(ctx, x - 12, y - 51, 24, 3, '#e5c587');
  if (avatar.accessory === 5) {
    rect(ctx, x - 15, y - 37, 4, 5, '#ffd98c');
    rect(ctx, x + 12, y - 37, 4, 5, '#ffd98c');
  }
}

export function renderRoom(ctx, kind, stations, player, avatar, options, nearby, tick, walking) {
  const [accent, wall] = palettes[kind];
  background(ctx, kind, accent, wall);
  const actors = [...stations, { ...player, player: true }];
  actors.sort((a, b) => a.y - b.y).forEach((actor) => {
    if (actor.player) drawAvatar(ctx, actor, avatar, options, tick, walking);
    else drawStation(ctx, actor, accent, actor.id === nearby, options);
  });
  const vignette = ctx.createRadialGradient(480, 260, 180, 480, 260, 560);
  vignette.addColorStop(0, '#02041000');
  vignette.addColorStop(1, '#020410aa');
  rect(ctx, 0, 0, 960, 540, vignette);
}
