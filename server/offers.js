export const technicalOffers = [
  {
    company: 'NovaTech AI',
    title: 'Stage PFE · Ingénieur IA générative',
    hook: 'Comment aider une équipe à retrouver la bonne procédure parmi des centaines de documents ? Notre équipe recrute pour prototyper un assistant documentaire.',
    mission: 'Construire le prototype, relier chaque réponse à ses sources et mesurer sa fiabilité sur un jeu de questions métier.',
    skills: ['Python', 'RAG', 'embeddings', 'évaluation de modèles', 'communication', 'LLM', 'recherche sémantique', 'bases vectorielles', 'prétraitement de texte', 'tests de régression'],
    tags: '#IA #GenAI #PFE'
  },
  {
    company: 'Carthage Cyber',
    title: 'Stage PFE · Analyste cybersécurité SOC',
    hook: 'Une alerte vient de remonter. Est-ce un incident ou un faux positif ? Rejoignez notre équipe de défense pour apprendre à faire la différence.',
    mission: 'Analyser les alertes d’un environnement de formation, documenter vos investigations et améliorer les tableaux de bord de supervision.',
    skills: ['SIEM', 'analyse de logs', 'triage des alertes', 'réponse à incident', 'MITRE ATT&CK', 'corrélation d’événements', 'tableaux de bord', 'faux positifs', 'documentation technique', 'veille sécurité'],
    tags: '#Cybersécurité #SOC #PFE'
  },
  {
    company: 'Medina Sensors',
    title: 'Stage PFE · Développement IoT',
    hook: 'Nos capteurs suivent la consommation d’énergie des bâtiments. Votre défi consiste à rendre leurs mesures fiables et faciles à consulter.',
    mission: 'Brancher des capteurs à une passerelle, transmettre leurs mesures et tester la continuité du service en cas de coupure réseau.',
    skills: ['ESP32', 'MQTT', 'C++', 'télémétrie', 'systèmes embarqués', 'capteurs', 'Wi-Fi', 'passerelle IoT', 'gestion de l’énergie', 'tests d’intégration'],
    tags: '#IoT #Énergie #PFE'
  },
  {
    company: 'GreenData',
    title: 'Stage PFE · Data Engineer',
    hook: 'Nos équipes consolident encore leurs chiffres à la main. Vous allez transformer ce travail en un flux de données automatisé et fiable.',
    mission: 'Regrouper des sources hétérogènes, contrôler les données à chaque étape et documenter les tables destinées au reporting.',
    skills: ['SQL', 'Python', 'Apache Airflow', 'ETL', 'qualité des données', 'modélisation des données', 'PostgreSQL', 'orchestration', 'reporting', 'documentation'],
    tags: '#DataEngineering #Data #PFE'
  },
  {
    company: 'Atlas Cloud',
    title: 'Stage PFE · Cloud Engineer',
    hook: 'Nous préparons un environnement cloud réutilisable pour nos équipes produit. Partant·e pour poser les premières briques ?',
    mission: 'Décrire l’infrastructure, isoler les services et suivre les coûts au fil des déploiements de test.',
    skills: ['AWS', 'Terraform', 'IAM', 'réseau cloud', 'FinOps', 'VPC', 'Infrastructure as Code', 'CloudWatch', 'gestion des coûts', 'moindre privilège'],
    tags: '#Cloud #Infrastructure #PFE'
  },
  {
    company: 'SecureFlow',
    title: 'Stage PFE · DevSecOps',
    hook: 'Nous voulons détecter les risques dès la revue de code. Venez intégrer les contrôles dont les développeurs ont besoin dans leur flux quotidien.',
    mission: 'Mettre en place des contrôles sur les dépendances et les images conteneurs, puis rendre les résultats exploitables par les équipes.',
    skills: ['CI/CD', 'SAST', 'SCA', 'SBOM', 'gestion des secrets', 'analyse de conteneurs', 'signature d’artefacts', 'contrôles de conformité', 'gestion des dépendances', 'remédiation'],
    tags: '#DevSecOps #SécuritéLogicielle #PFE'
  },
  {
    company: 'PixelLab Platform',
    title: 'Stage PFE · DevOps',
    hook: 'Livrer une nouvelle version demande encore plusieurs étapes manuelles. Votre mission est de rendre les déploiements reproductibles et observables.',
    mission: 'Automatiser la livraison sur un environnement de test, suivre l’état des services et documenter le retour à une version stable.',
    skills: ['Docker', 'Kubernetes', 'CI/CD', 'Prometheus', 'observabilité', 'GitOps', 'Helm', 'Grafana', 'rollback', 'automatisation'],
    tags: '#DevOps #PlatformEngineering #PFE'
  }
];

export function formatOffer({ hook, mission, skills, tags }) {
  return `${hook}\n\n🎯 Votre mission\n${mission}\n\n🛠 Compétences recherchées\n${skills.join(' · ')}\n\n📩 Pour candidater, envoyez votre CV et présentez un projet qui illustre une de ces compétences.\n\n${tags}`;
}
