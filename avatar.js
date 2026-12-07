export const avatarOptions = {
  body: ['Standard', 'Athlétique', 'Compact'],
  hair: ['Court', 'Bouclé', 'Crête', 'Rasé', 'Carré', 'Queue haute', 'Tresses', 'Chignon bas', 'Raie latérale', 'Ondulations longues', 'Coupe dégradée', 'Afro', 'Box braids'],
  skin: ['#f1bd96', '#c48258', '#875139', '#57342b', '#e3a67f', '#a86949'],
  suit: ['#7b64ee', '#219983', '#d76751', '#407adb', '#af2163', '#20263b', '#e4b54b', '#ddd9ee'],
  accessory: ['Sans accessoire', 'Badge professionnel', 'Écouteurs discrets', 'Lunettes', 'Serre-tête', 'Boucles d’oreilles', 'Sac de travail', 'Montre'],
  outfit: ['Blazer et pantalon', 'Chemise et chinos', 'Robe de bureau', 'Costume croisé', 'Tailleur pantalon', 'Trench de ville', 'Chemisier et jupe', 'Veste et pantalon large', 'Gilet trois-pièces', 'Cardigan et pantalon', 'Polo et chinos', 'Tailleur jupe', 'Combinaison de bureau', 'Blazer à col châle'],
  hairColor: ['#231b35', '#563427', '#d2a34d', '#ad442c', '#a361e7', '#c9d2ea'],
  makeup: ['Sans maquillage', 'Gloss rose', 'Blush corail', 'Eyeliner', 'Lipstick rouge', 'Paillettes'],
  shoes: ['Derbies noires', 'Baskets blanches', 'Mocassins camel', 'Escarpins', 'Bottines'],
  pose: ['Main sur la hanche', 'Salut', 'Pose de podium', 'Bras croisés'],
  gender: ['Femme', 'Homme'],
  eyeColor: ['#503128', '#557d9c', '#56806b', '#8b6845', '#483d54'],
  brows: ['Naturels', 'Fins', 'Épais', 'Arquès'],
  facialHair: ['Rasé', 'Barbe courte', 'Moustache', 'Bouc'],
  lipColor: ['Automatique', 'Rose nude', 'Baie', 'Corail', 'Rouge classique', 'Prune'],
  eyeMakeup: ['Automatique', 'Fard taupe', 'Eyeliner', 'Fard cuivre', 'Mascara'],
  cheeks: ['Automatique', 'Pêche', 'Rose', 'Bronze', 'Illuminateur']
};

export const defaultAvatar = Object.fromEntries(Object.keys(avatarOptions).map((key) => [key, 0]));
const originalFields = new Set(['body', 'hair', 'skin', 'suit', 'accessory']);

export function avatarWithDefaults(value) {
  return Object.fromEntries(Object.keys(avatarOptions).map((key) => [key, value?.[key] ?? defaultAvatar[key]]));
}

export function validAvatar(value) {
  return value && Object.entries(avatarOptions).every(([key, options]) => {
    if (!originalFields.has(key) && value[key] === undefined) return true;
    return Number.isInteger(value[key]) && value[key] >= 0 && value[key] < options.length;
  });
}
