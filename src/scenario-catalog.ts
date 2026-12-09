export const scenarioCatalog = {
  station: {
    id: 'station',
    number: '01',
    title: '桜のホームで',
    preview: '電車を見送った午後、待合室のベンチで気づいたこと。',
    image: '/media/station-waiting.webp',
  },
  cafe: {
    id: 'cafe',
    number: '02',
    title: '雨上がりの窓辺',
    preview: '閉まっていた本屋の帰り道、雨が降り出した。',
    image: '/media/cafe-street.webp',
  },
  shore: {
    id: 'shore',
    number: '03',
    title: '夕凪の帰り道',
    preview: '灯りがつき始めた坂道から、海へ寄り道する。',
    image: '/media/shore-lane.webp',
  },
} as const;

export type ScenarioId = keyof typeof scenarioCatalog;

export const titlePortrait = '/media/haru/smile.webp';

export function scenarioId(value: unknown): ScenarioId | undefined {
  return typeof value === 'string' && Object.hasOwn(scenarioCatalog, value)
    ? value as ScenarioId
    : undefined;
}

export function scenarioHref(id?: string, login?: 'failed' | 'denied' | 'unavailable') {
  const query = new URLSearchParams();
  if (id) query.set('scene', id);
  if (login) query.set('login', login);
  return query.size ? '/?' + query.toString() : '/';
}
