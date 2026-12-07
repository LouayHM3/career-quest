import { db } from './db.js';

const add = db.prepare('INSERT OR IGNORE INTO groups(code,name,members_json) VALUES (?,?,?)');
for (const [code, name, members] of [
  ['EQUIPE', 'Les Explorateurs', ['Lina', 'Yanis']],
  ['FUTURE', 'Les Visionnaires', ['Sarah', 'Adam']],
  ['TALENT', 'Les Talents', ['Nora', 'Mehdi']]
]) add.run(code, name, JSON.stringify(members));
console.log('Seed terminé : 3 groupes, 5 sujets, 15 mots-clés, 6 erreurs CV et 5 erreurs lettre.');
db.close();
