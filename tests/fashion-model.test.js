import test from 'node:test';
import assert from 'node:assert/strict';
import { Box3 } from 'three';
import { avatarOptions, defaultAvatar } from '../avatar.js';
import { buildAvatar, poseFashionAvatar } from '../client/FashionModel.js';

test('les tenues professionnelles produisent des modèles articulés dans le cadre de la passerelle', () => {
  for (const [outfit, name] of avatarOptions.outfit.entries()) {
    const avatar = buildAvatar({ ...defaultAvatar, outfit, gender: outfit % 2, accessory: outfit % avatarOptions.accessory.length, hair: outfit % avatarOptions.hair.length });
    const { min, max } = new Box3().setFromObject(avatar.body);
    assert.ok(min.y > -.25 && max.y < 3.4, name);
    assert.ok(max.x - min.x > .5, name);
    assert.equal(avatar.legs.length, 2);
    assert.equal(avatar.arms.length, 2);
  }
});

test('la marche plie séparément les deux genoux et la pose modifie les coudes', () => {
  const avatar = buildAvatar({ ...defaultAvatar, gender: 1, pose: 3 });
  poseFashionAvatar(avatar, { walk: true, time: 700 });
  const knees = avatar.legs.map(({ knee }) => knee.rotation.x);
  const elbows = avatar.arms.map(({ elbow }) => elbow.rotation.x);
  assert.notEqual(...knees);
  assert.notEqual(...elbows);
  poseFashionAvatar(avatar, { pose: true, time: 3820 });
  assert.ok(avatar.arms.every(({ elbow }) => elbow.rotation.x < -.5));
  assert.ok(avatar.eyes.every((eye) => eye.scale.y < .3));
});
