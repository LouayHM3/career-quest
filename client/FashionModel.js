import * as THREE from 'three';
import { avatarOptions, avatarWithDefaults } from '../avatar.js';

const sphere = new THREE.SphereGeometry(1, 24, 16);
const cylinder = new THREE.CylinderGeometry(1, 1, 1, 24);
const forward = new THREE.Vector3(0, 1, 0);

function material(color, roughness = .68, metalness = 0) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

function mesh(parent, geometry, finish, x, y, z, sx = 1, sy = 1, sz = 1) {
  const part = new THREE.Mesh(geometry, finish);
  part.position.set(x, y, z);
  part.scale.set(sx, sy, sz);
  parent.add(part);
  return part;
}

function oval(parent, finish, x, y, z, sx, sy, sz) {
  return mesh(parent, sphere, finish, x, y, z, sx, sy, sz);
}

function tube(parent, finish, points, radius) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  return mesh(parent, new THREE.TubeGeometry(curve, 16, radius, 6, false), finish, 0, 0, 0);
}

function limb(parent, finish, from, to, radiusA, radiusB) {
  const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to);
  const middle = a.clone().lerp(b, .5);
  const segment = mesh(parent, new THREE.CylinderGeometry(radiusB, radiusA, a.distanceTo(b), 16), finish, ...middle);
  segment.quaternion.setFromUnitVectors(forward, b.sub(a).normalize());
}

function garment(parent, finish, profile, depth = .68, pleats = 0) {
  const geometry = new THREE.LatheGeometry(profile.map(([radius, y]) => new THREE.Vector2(radius, y)), 64);
  const p = geometry.attributes.position;
  if (pleats) {
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      const ruffle = 1 + Math.cos(Math.atan2(x, z) * 10) * pleats * Math.max(0, 1 - (p.getY(i) - profile[0][1]));
      p.setXYZ(i, x * ruffle, p.getY(i), z * ruffle);
    }
    geometry.computeVertexNormals();
  }
  return mesh(parent, geometry, finish, 0, 0, 0, 1, 1, depth);
}

function panel(parent, finish, vertices) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices.flat(), 3));
  geometry.computeVertexNormals();
  return mesh(parent, geometry, finish, 0, 0, 0);
}

export function buildAvatar(value) {
  const v = avatarWithDefaults(value);
  const body = new THREE.Group();
  const clothes = new THREE.Group();
  body.add(clothes);
  const skin = material(avatarOptions.skin[v.skin], .56);
  const skinShadow = material(new THREE.Color(avatarOptions.skin[v.skin]).multiplyScalar(.82));
  const hair = material(avatarOptions.hairColor[v.hairColor], .38);
  const hairHighlight = material(new THREE.Color(avatarOptions.hairColor[v.hairColor]).lerp(new THREE.Color('#fff2dd'), .13), .44);
  const fabric = material(avatarOptions.suit[v.suit], .67);
  const contrast = material(new THREE.Color(avatarOptions.suit[v.suit]).lerp(new THREE.Color('#10152e'), .36));
  const trouser = material([1, 10].includes(v.outfit) ? '#6d5745' : new THREE.Color(avatarOptions.suit[v.suit]).lerp(new THREE.Color('#11192c'), .40));
  const white = material('#f7f4ee');
  const ink = material('#262038');
  const gold = material('#d7a961', .34, .53);
  const shoe = material(['#171c2b', '#f6f4ed', '#9e6442', '#333146', '#402f31'][v.shoes], .46);
  const lipstick = material(v.lipColor ? ['#99605c', '#b47a76', '#a53867', '#da715a', '#a52240', '#72385d'][v.lipColor] :
    ['#99605c', '#cb6b7b', '#ab625d', '#995c61', '#a52240', '#b3636f'][v.makeup], .47);
  const masculine = v.gender === 1;
  const width = [1, 1.13, .93][v.body];
  const shoulder = (masculine ? .367 : .319) * width;
  const skirt = [2, 6, 11].includes(v.outfit);
  const bareSleeve = [1, 2, 6, 10].includes(v.outfit);
  const shirt = [1, 6].includes(v.outfit);
  const waist = (masculine ? .259 : .226) * width;
  const hip = (masculine ? .285 : .305) * width;

  const legs = [-1, 1].map((side) => {
    const group = new THREE.Group();
    group.position.set(side * hip * .46, 1.56, 0);
    body.add(group);
    const legFinish = skirt ? skin : v.outfit === 12 ? fabric : trouser;
    const wide = [7, 12].includes(v.outfit) ? 1.23 : 1;
    limb(group, legFinish, [0, 0, 0], [side * .02, -.68, .015], .136 * wide, .10 * wide);
    const knee = new THREE.Group();
    knee.position.set(side * .02, -.68, .015);
    group.add(knee);
    oval(knee, legFinish, 0, .008, 0, .103 * wide, .108, .104);
    limb(knee, legFinish, [0, 0, 0], [side * .015, -.7, 0], .10 * wide, .067 * wide);
    const foot = new THREE.Group();
    foot.position.set(side * .015, -.70, 0);
    knee.add(foot);
    oval(foot, shoe, 0, -.095, .063, .091, .064, .169);
    oval(foot, shoe, 0, -.052, -.022, .076, v.shoes === 4 ? .13 : .072, .093);
    return { hip: group, knee, foot };
  });
  oval(clothes, skirt || v.outfit === 12 ? fabric : trouser, 0, 1.58, 0, hip, .24, .197);
  garment(clothes, shirt ? white : fabric, [
    [0, 1.57], [hip, 1.58], [hip * .97, 1.76], [waist, 1.96],
    [.26 * width, 2.16], [shoulder, 2.31], [.265 * width, 2.39], [.14, 2.43], [0, 2.43]
  ], .69);

  if (skirt || v.outfit === 5) {
    garment(clothes, fabric, [
      [0, .83], [v.outfit === 5 ? .36 : .33, .86], [.34, 1.1], [.32, 1.42],
      [.29 * width, 1.66], [waist, 1.98], [0, 1.98]
    ], .73, v.outfit === 6 ? .075 : .018);
    garment(clothes, contrast, [[waist, 1.895], [waist * 1.05, 1.92], [waist, 1.966]], .71);
    if (v.outfit === 6) garment(clothes, white, [[0, 1.96], [waist, 1.96], [.28, 2.16], [shoulder, 2.31], [.14, 2.43], [0, 2.43]], .70);
  }
  const jacket = [0, 3, 4, 5, 7, 8, 11, 13].includes(v.outfit);
  if (jacket) {
    white.side = THREE.DoubleSide;
    contrast.side = THREE.DoubleSide;
    panel(clothes, white, [[-.14, 2.405, .12], [.135, 2.405, .12], [0, 1.94, .199]]);
    for (const side of [-1, 1]) {
      if (v.outfit === 13) tube(clothes, contrast, [[side * .13, 2.40, .137], [side * .20, 2.24, .20], [side * .10, 2.02, .205], [0, 1.93, .211]], .043);
      else panel(clothes, contrast, [[side * .145, 2.41, .12], [side * .21, 2.25, .205], [side * .033, 2.07, .214], [side * .145, 2.41, .12], [side * .033, 2.07, .214], [0, 2.16, .212]]);
      tube(clothes, fabric, [[side * .22, 1.902, .15], [side * .145, 1.922, .183], [side * .095, 1.917, .191]], .012);
      const columns = v.outfit === 3 ? [side * .09] : side === 1 ? [.026] : [];
      columns.forEach((x) => [1.94, 1.81, 1.68].forEach((y) => oval(clothes, gold, x, y, .21, .017, .017, .008)));
    }
    if ([3, 8].includes(v.outfit)) {
      contrast.side = THREE.DoubleSide;
      panel(clothes, contrast, [[-.024, 2.395, .181], [.025, 2.395, .181], [.039, 2.15, .23], [-.024, 2.395, .181], [.039, 2.15, .23], [0, 2.108, .231]]);
    }
  } else if (shirt || [9, 10, 12].includes(v.outfit)) {
    tube(clothes, contrast, [[0, 2.35, .163], [0, 2.2, .215], [0, 1.966, .182]], .012);
    [2.25, 2.12, 2].forEach((y) => oval(clothes, gold, 0, y, .219, .014, .014, .009));
    if (v.outfit === 9) {
      garment(clothes, contrast, [[hip * .97, 1.64], [hip, 1.675], [hip * .96, 1.73]], .70);
      tube(clothes, contrast, [[-.10, 2.39, .13], [0, 2.22, .215], [.10, 2.39, .13]], .019);
    }
    if (v.outfit === 10) {
      tube(clothes, white, [[-.13, 2.40, .12], [-.06, 2.31, .18], [0, 2.32, .188], [.06, 2.31, .18], [.13, 2.40, .12]], .026);
      oval(clothes, white, -.145, 2.19, .175, .038, .014, .006);
    }
    if (v.outfit === 12) garment(clothes, contrast, [[waist, 1.89], [waist * 1.05, 1.925], [waist, 1.97]], .72);
  }

  const arms = [-1, 1].map((side) => {
    const arm = new THREE.Group();
    arm.position.set(side * shoulder, 2.32, 0);
    arm.rotation.z = side * .12;
    body.add(arm);
    const sleeve = shirt ? white : fabric;
    oval(arm, sleeve, 0, -.041, 0, .097, .119, .106);
    limb(arm, sleeve, [0, -.04, 0], [side * .02, bareSleeve ? -.25 : -.402, .005], .101, .081);
    if (bareSleeve) limb(arm, skin, [side * .014, -.248, .004], [side * .02, -.405, .006], .082, .074);
    const elbow = new THREE.Group();
    elbow.position.set(side * .02, -.402, .006);
    arm.add(elbow);
    oval(elbow, bareSleeve ? skin : sleeve, 0, .006, 0, .08, .076, .08);
    limb(elbow, bareSleeve ? skin : sleeve, [0, 0, 0], [side * .017, -.315, .027], .077, .059);
    if (!bareSleeve) limb(elbow, shirt ? sleeve : white, [side * .016, -.307, .026], [side * .019, -.365, .031], .061, .056);
    oval(elbow, skin, side * .019, -.414, .031, .061, .091, .046);
    if (v.accessory === 7 && side === -1) oval(elbow, gold, 0, -.347, .062, .044, .045, .025);
    if (v.accessory === 6 && side === 1) {
      const bag = new THREE.Group();
      bag.position.set(.025, -.59, .03);
      elbow.add(bag);
      oval(bag, contrast, .04, -.07, 0, .153, .175, .065);
      tube(bag, contrast, [[-.07, .01, 0], [-.05, .138, 0], [.12, .138, 0], [.15, .01, 0]], .018);
      oval(bag, gold, .04, -.055, .064, .026, .014, .007);
    }
    return { shoulder: arm, elbow };
  });

  mesh(body, cylinder, skin, 0, 2.463, 0, .104, .188, .105);
  const head = new THREE.Group();
  head.position.set(0, 2.769, 0);
  body.add(head);
  if (v.hair !== 3) {
    const long = [4, 5, 6, 9, 12].includes(v.hair);
    oval(head, hair, 0, long ? -.045 : .085, -.106, v.hair === 10 ? .225 : .256, long ? .35 : .286, .219);
    for (const side of [-1, 1]) {
      if ([1, 4, 5, 6, 9, 12].includes(v.hair)) {
        const count = v.hair === 12 ? 14 : v.hair === 6 || v.hair === 9 ? 9 : 5;
        for (let i = 0; i < count; i++) {
          const y = .14 - i * (v.hair === 12 ? .044 : .059);
          const x = side * (.222 + Math.sin(i * 1.35) * (v.hair === 9 ? .048 : .019));
          oval(head, i % 2 ? hair : hairHighlight, x, y, -.056, v.hair === 12 ? .043 : .071, .073, .088);
          if (long && i % 2 === 0) tube(head, hairHighlight, [[x - .018, y + .042, .008], [x, y, .024], [x + .013, y - .037, .003]], .005);
        }
        if (v.hair === 12) oval(head, gold, side * .227, -.42, -.039, .043, .018, .064);
      }
    }
    if (v.hair === 5) oval(head, hair, 0, -.08, -.261, .101, .32, .093).rotation.x = -.25;
    if (v.hair === 7) {
      oval(head, hair, 0, -.115, -.245, .138, .112, .129);
      for (let i = 0; i < 5; i++) oval(head, i % 2 ? hairHighlight : hair, -.085 + i * .043, -.111, -.29, .035, .095, .067).rotation.z = i * .17;
    }
    if (v.hair === 11) {
      for (let i = 0; i < 32; i++) {
        const angle = i * 2.39996;
        const level = (i % 8) / 8;
        const radius = .24 * Math.sin((.24 + .72 * level) * Math.PI);
        oval(head, i % 4 ? hair : hairHighlight, Math.cos(angle) * radius, .17 + (1 - level) * .22, Math.sin(angle) * radius - .06, .080, .08, .08);
      }
    }
  }
  oval(head, skin, 0, .01, .005, masculine ? .235 : .216, .295, .199);
  oval(head, skin, 0, -.124, .034, masculine ? .184 : .151, masculine ? .145 : .127, .159);
  const eyes = [];
  const iris = material(avatarOptions.eyeColor[v.eyeColor], .42);
  const blush = ['#c57177', '#dd927a', '#c96b89', '#ae7a4f', '#edbc96'];
  const shadow = ['#816c73', '#8a767e', '#403849', '#bf835f', '#51425a'];
  for (const side of [-1, 1]) {
    oval(head, skinShadow, side * .213, -.01, -.004, .043, .072, .032).rotation.z = -.19 * side;
    if (v.accessory === 5) oval(head, gold, side * .223, -.061, .029, .021, .036, .015);
    const eye = new THREE.Group();
    eyes.push(eye);
    head.add(eye);
    if ([1, 3].includes(v.eyeMakeup)) oval(head, material(shadow[v.eyeMakeup]), side * .096, .034, .176, .059, .023, .014);
    oval(eye, white, side * .091, .012, .18, .057, masculine ? .025 : .030, .025).rotation.z = side * .13;
    oval(eye, iris, side * .086, .008, .202, .026, .026, .013);
    oval(eye, ink, side * .086, .009, .212, .014, .019, .007);
    oval(eye, white, side * .087 - .006, .021, .222, .008, .007, .004);
    tube(head, hair, [[side * .044, .077, .193], [side * .082, v.brows === 3 ? .104 : .090, .195], [side * .133, .073, .166]], [.009, .005, .015, .009][v.brows]);
    tube(eye, ink, [[side * .041, .021, .191], [side * .091, .037, .204], [side * .139, .022, .176]], v.eyeMakeup === 2 || v.makeup === 3 ? .011 : .006);
    if (v.eyeMakeup === 4) for (let i = 0; i < 3; i++) {
      const x = side * (.111 + i * .012);
      tube(eye, ink, [[x, .028, .189 - i * .008], [x + side * .012, .043 - i * .002, .191 - i * .008]], .0035);
    }
    if (v.cheeks || v.makeup === 2 || v.makeup === 5) oval(head, material(blush[v.cheeks || (v.makeup === 5 ? 4 : 0)]), side * .154, -.068, .139, .038, .014, .009);
    if ([1, 2].includes(v.facialHair)) tube(head, hair, [[side * .008, -.096, .222], [side * .05, -.107, .193], [side * .078, -.118, .166]], v.facialHair === 2 ? .013 : .009);
    if (v.facialHair === 1) tube(head, hair, [[side * .189, -.055, .091], [side * .152, -.163, .097], [side * .073, -.224, .128], [0, -.229, .132]], .03);
  }
  if (v.facialHair === 3) oval(head, hair, 0, -.205, .146, .058, .033, .036);
  oval(head, skinShadow, 0, -.050, .198, .034, .053, .024);
  oval(head, skin, 0, -.049, .22, .029, .037, .022);
  oval(head, lipstick, 0, -.119, .182, .055, .016, .024);
  oval(head, lipstick, 0, -.135, .177, .044, .013, .019);
  tube(head, ink, [[-.047, -.124, .193], [0, -.124, .207], [.047, -.124, .193]], .003);
  if (v.hair !== 3) {
    const cap = oval(head, hair, v.hair === 8 ? -.023 : -.014, .157, -.031, .235, v.hair === 2 ? .200 : .161, .211);
    cap.rotation.z = v.hair === 8 ? .39 : .2;
    for (let i = 0; i < 6; i++) {
      const x = -.183 + i * .052;
      if (v.hair !== 11) tube(head, hairHighlight, [[x, .151 + i * .009, .119], [x * .81, .234 + (v.hair === 8 ? x * .22 : 0), .135], [x * .55 + .046, .271, .07]], v.hair === 10 ? .004 : .007);
    }
  }
  if (v.accessory === 1) oval(clothes, gold, -.171, 2.23, .207, .03, .041, .01);
  if (v.accessory === 2) for (const side of [-1, 1]) oval(head, white, side * .225, -.015, .026, .015, .036, .014);
  if (v.accessory === 3) {
    for (const side of [-1, 1]) {
      const frame = mesh(head, new THREE.TorusGeometry(.054, .006, 7, 22), ink, side * .088, .01, .218, 1.10, .70, 1);
      frame.rotation.y = side * .12;
    }
    tube(head, ink, [[-.032, .016, .218], [0, .026, .230], [.032, .016, .218]], .006);
  }
  if (v.accessory === 4) tube(head, gold, [[-.202, .09, -.014], [-.173, .217, .105], [0, .272, .106], [.168, .197, .096], [.205, .085, -.02]], .014);

  return { body, legs, arms, head, eyes, pose: v.pose };
}

function disposeAvatar(model) {
  const materials = new Set();
  model?.body.traverse((part) => {
    if (!part.isMesh) return;
    if (part.geometry !== sphere && part.geometry !== cylinder) part.geometry.dispose();
    materials.add(part.material);
  });
  materials.forEach((finish) => finish.dispose());
}

export function poseFashionAvatar(model, { rotation = 0, time = 0, walk = false, pose = false } = {}) {
  const phase = time / 145;
  const sway = Math.sin(phase);
  const breath = Math.sin(time / 790);
  model.body.rotation.y = rotation + (walk ? sway * .045 : breath * .012);
  model.body.rotation.z = walk ? sway * .018 : breath * .006;
  model.body.position.x = walk ? sway * .027 : 0;
  model.body.position.y = walk ? .013 + Math.abs(Math.cos(phase)) * .034 : breath * .009;
  model.legs.forEach(({ hip, knee, foot }, index) => {
    const step = walk ? Math.sin(phase + index * Math.PI) : 0;
    const swing = Math.max(0, Math.cos(phase + index * Math.PI));
    hip.rotation.x = -.31 * step;
    hip.rotation.z = walk ? Math.sign(index - .5) * sway * .024 : 0;
    knee.rotation.x = walk ? .075 + swing * .49 : .025;
    foot.rotation.x = walk ? -.17 * step - swing * .19 : 0;
  });
  model.arms.forEach(({ shoulder, elbow }, index) => {
    const side = index ? 1 : -1;
    shoulder.rotation.x = walk ? sway * side * .25 : breath * .02;
    shoulder.rotation.z = (walk ? .10 : .12) * side;
    elbow.rotation.x = walk ? -.16 - Math.max(0, -sway * side) * .27 : -.11;
    elbow.rotation.z = 0;
    if (pose && model.pose === 0 && index) {
      shoulder.rotation.z = .28;
      elbow.rotation.z = -.95;
    } else if (pose && model.pose === 1 && index) {
      shoulder.rotation.z = 1.58 + Math.sin(time / 150) * .12;
      elbow.rotation.z = .65 + Math.sin(time / 120) * .19;
    } else if (pose && model.pose === 2) {
      shoulder.rotation.z = side * .30;
      elbow.rotation.x = -.35;
    } else if (pose && model.pose === 3) {
      shoulder.rotation.x = -.38;
      elbow.rotation.x = -.72;
      elbow.rotation.z = -side * 1.12;
    }
  });
  model.head.rotation.z = pose ? -.035 + breath * .012 : walk ? -.025 * sway : 0;
  model.head.rotation.y = walk ? -.05 * sway : breath * .02;
  const blink = Math.abs((time % 4100) - 3820);
  const openness = blink < 95 ? Math.max(.08, blink / 95) : 1;
  model.eyes.forEach((eye) => { eye.scale.y = openness; });
}

export function createFashionRenderer(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setClearColor(0, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.29;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, .1, 35);
  camera.position.set(0, 1.78, 7.9);
  camera.lookAt(0, 1.53, 0);
  scene.add(new THREE.HemisphereLight('#f8fbff', '#af9bbc', 2.0));
  const key = new THREE.DirectionalLight('#fff3e6', 2.7);
  key.position.set(-3, 5, 4);
  const rim = new THREE.DirectionalLight('#a9d9ff', 2.0);
  rim.position.set(3, 3, -2);
  scene.add(key, rim);
  let model, signature;
  return {
    resize(width, height) {
      renderer.setSize(width, height, false);
      camera.aspect = width / Math.max(height, 1);
      camera.updateProjectionMatrix();
    },
    draw(value, { rotation = 0, time = 0, walk = false, pose = false, closeUp = false } = {}) {
      const next = JSON.stringify(avatarWithDefaults(value));
      if (signature !== next) {
        if (model) scene.remove(model.body);
        disposeAvatar(model);
        model = buildAvatar(value);
        signature = next;
        scene.add(model.body);
      }
      if (closeUp) {
        camera.position.set(0, 2.79, 1.97 / Math.min(1, camera.aspect));
        camera.lookAt(0, 2.715, 0);
      } else {
        camera.position.set(0, 1.78, 7.9);
        camera.lookAt(0, 1.53, 0);
      }
      poseFashionAvatar(model, { rotation, time, walk, pose });
      renderer.render(scene, camera);
    },
    dispose() {
      disposeAvatar(model);
      renderer.dispose();
    }
  };
}
