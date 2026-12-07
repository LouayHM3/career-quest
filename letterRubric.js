export const letterRubric = [
  { key: 'fit', label: 'Adéquation au poste', hint: 'La lettre nomme le poste et explique la motivation pour cette entreprise.', max: 5 },
  { key: 'evidence', label: 'Exemples et compétences', hint: 'Les compétences pertinentes sont illustrées par des exemples concrets.', max: 5 },
  { key: 'structure', label: 'Structure', hint: 'L’introduction, le développement et la conclusion sont clairs.', max: 5 },
  { key: 'writing', label: 'Qualité de la rédaction', hint: 'Le ton est professionnel, le texte précis et la langue soignée.', max: 5 }
];

export const letterMaxScore = letterRubric.reduce((total, criterion) => total + criterion.max, 0);
