export interface Mood {
  value: number;
  emoji: string;
  label: string;
  color: string;
  group: string;
}

/**
 * Palette d'humeurs, rangée du plus positif (verts) au plus difficile (rouges).
 * Les valeurs 1 à 5 sont les cinq humeurs d'origine : les jours déjà remplis gardent leur couleur.
 */
export const MOOD_GROUPS: { name: string; moods: Mood[] }[] = [
  {
    name: 'Très bien',
    moods: [
      { value: 6, emoji: '🤩', label: 'Euphorique', color: '#88ddb2', group: 'Très bien' },
      { value: 1, emoji: '😄', label: 'Super', color: '#a8dcb8', group: 'Très bien' },
      { value: 7, emoji: '😊', label: 'Joyeuse', color: '#9dddaa', group: 'Très bien' },
      { value: 8, emoji: '😎', label: 'Fière', color: '#a4daa4', group: 'Très bien' },
      { value: 9, emoji: '🌸', label: 'Épanouie', color: '#97d8c3', group: 'Très bien' },
      { value: 10, emoji: '🙏', label: 'Reconnaissante', color: '#97d8d0', group: 'Très bien' },
    ],
  },
  {
    name: 'Bien',
    moods: [
      { value: 11, emoji: '💪', label: 'Motivée', color: '#badd92', group: 'Bien' },
      { value: 2, emoji: '🙂', label: 'Bien', color: '#d3eaa9', group: 'Bien' },
      { value: 12, emoji: '✨', label: 'Inspirée', color: '#e6e9a0', group: 'Bien' },
      { value: 13, emoji: '🎨', label: 'Créative', color: '#f2e097', group: 'Bien' },
      { value: 14, emoji: '😜', label: 'Espiègle', color: '#f7d69c', group: 'Bien' },
      { value: 15, emoji: '🥰', label: 'Aimée', color: '#e3c0e3', group: 'Bien' },
    ],
  },
  {
    name: 'Calme',
    moods: [
      { value: 16, emoji: '😌', label: 'Sereine', color: '#a6d9de', group: 'Calme' },
      { value: 17, emoji: '🛋️', label: 'Détendue', color: '#aad5e4', group: 'Calme' },
      { value: 18, emoji: '🌊', label: 'Apaisée', color: '#afd0e9', group: 'Calme' },
      { value: 19, emoji: '💭', label: 'Rêveuse', color: '#b8c5ea', group: 'Calme' },
      { value: 20, emoji: '🧐', label: 'Curieuse', color: '#c0bfe8', group: 'Calme' },
    ],
  },
  {
    name: 'Neutre',
    moods: [
      { value: 3, emoji: '😐', label: 'Moyen', color: '#fae9a6', group: 'Neutre' },
      { value: 21, emoji: '😶', label: 'Neutre', color: '#c6c4cf', group: 'Neutre' },
      { value: 22, emoji: '😴', label: 'Fatiguée', color: '#c6bcd7', group: 'Neutre' },
      { value: 23, emoji: '🍂', label: 'Nostalgique', color: '#cfbbdd', group: 'Neutre' },
      { value: 24, emoji: '🌧️', label: 'Mélancolique', color: '#b9a8d6', group: 'Neutre' },
    ],
  },
  {
    name: 'Bof',
    moods: [
      { value: 4, emoji: '😕', label: 'Bof', color: '#f8c8a6', group: 'Bof' },
      { value: 25, emoji: '🥱', label: 'Ennuyée', color: '#eac9a4', group: 'Bof' },
      { value: 26, emoji: '🫠', label: 'Distraite', color: '#ecbda2', group: 'Bof' },
      { value: 27, emoji: '😬', label: 'Stressée', color: '#edab97', group: 'Bof' },
      { value: 28, emoji: '😰', label: 'Anxieuse', color: '#e89d91', group: 'Bof' },
    ],
  },
  {
    name: 'Difficile',
    moods: [
      { value: 29, emoji: '😢', label: 'Triste', color: '#e5a4ae', group: 'Difficile' },
      { value: 30, emoji: '😤', label: 'Irritée', color: '#ec8a83', group: 'Difficile' },
      { value: 31, emoji: '😡', label: 'En colère', color: '#e77474', group: 'Difficile' },
      { value: 32, emoji: '😵', label: 'Épuisée', color: '#d793aa', group: 'Difficile' },
      { value: 5, emoji: '😞', label: 'Dur', color: '#ebabc4', group: 'Difficile' },
      { value: 33, emoji: '😖', label: 'Submergée', color: '#d9788b', group: 'Difficile' },
      { value: 34, emoji: '🥀', label: 'Découragée', color: '#d090b0', group: 'Difficile' },
      { value: 35, emoji: '🫥', label: 'Seule', color: '#d2a3c4', group: 'Difficile' },
    ],
  },
];

export const MOODS: Mood[] = MOOD_GROUPS.flatMap((g) => g.moods);

export const moodColor = (m: number | null | undefined) =>
  MOODS.find((x) => x.value === m)?.color ?? null;

/** Couleurs douces pour les habitudes et les collections */
export const PASTELS = [
  '#a8dcb8', // menthe
  '#b9d8f0', // ciel
  '#cdb9ea', // lavande
  '#f4c2d7', // rose poudré
  '#f9d9a8', // abricot
  '#f6eba0', // beurre
  '#f2b8a8', // pêche
  '#bfe3df', // eau
];

export const STICKERS = ['⭐', '🌿', '🌸', '🐶', '🐱', '☕', '🎨', '📚', '🧘', '💪', '✈️', '🎁', '💡', '❤️', '🛒', '🧹'];

export const MONTH_MOTIFS = ['❄️', '💌', '🌱', '🌸', '🌼', '☀️', '🍉', '🌻', '🍂', '🎃', '🍁', '⭐'];
