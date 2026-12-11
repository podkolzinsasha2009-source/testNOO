export const subjects = {
  bio: { name: 'Биология', section: 'Анатомия и физиология человека', icon: 'bio' },
  chem: { name: 'Химия', section: 'Органическая химия', icon: 'chem' },
  ru: { name: 'Русский язык', section: 'Работа с текстом', icon: 'ru' },
};

export const catalog = [
  { id: 'analyzers', subject: 'bio', title: 'Анализаторы', workTitle: 'Тест по анализаторам', chapter: 'Анатомия и физиология человека' },
  { id: 'body', subject: 'bio', title: 'Опорно-двигательный аппарат и покровы', chapter: 'Тема 31 · Анатомия и физиология человека', status: 'В разделе пока нет тестовых материалов' },
  { id: 'redox', subject: 'chem', title: 'ОВР в органической химии', chapter: 'Блок 32 · Органическая химия', status: 'В блоке нет отдельного теста' },
  { id: 'alkenes', subject: 'chem', title: 'Алкены', workTitle: 'Основной тест', chapter: 'Блок 33 · Органическая химия' },
  { id: 'russian', subject: 'ru', title: 'Задание 1', workTitle: 'Тест к заданию 1', chapter: 'Теория 33 · Работа с текстом' },
];

const kinds = ['multi', 'single', 'order', 'match', 'number', 'word'];
const raster = /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const isImageList = images => images == null || Array.isArray(images) && images.every(im => im && typeof im.src === 'string' && raster.test(im.src) && typeof im.alt === 'string');
const idPattern = /^(?!(?:constructor|prototype)$)[a-z0-9][a-z0-9-]{0,80}$/;
const isLabel = value => typeof value === 'string' && value.trim().length > 0;
const isSource = (value, path) => typeof value === 'string' && value.startsWith('https://noo-school.ru/' + path);
const choices = list => Array.isArray(list) && list.length > 0 && list.every(entry => isLabel(entry.id) && typeof entry.text === 'string') && new Set(list.map(entry => entry.id)).size === list.length;

export function coursePath(test) {
  const [chapter, sectionName] = test.chapter.split(/\s+·\s+/, 2);
  const path = chapter.split(/\s*(?:→|›)\s*/).filter(Boolean);
  if (/^годовой курс/i.test(path[0]) && path.length > 1) path.shift();
  const section = test.section?.trim() || sectionName || path[0] || subjects[test.subject].section;
  const topic = test.topic?.trim() || path.slice(1).join(' → ') || (sectionName ? `${chapter}. ${test.title}` : test.title);
  return { section, topic };
}

// Older packages sometimes store the complete numbered choice list in the prompt.
export function orderQuestionForDisplay(q) {
  if (q.kind !== 'order' || !q.prompt || !q.options?.length) return q;
  const lines = q.prompt.trimEnd().split(/\r?\n/);
  const items = new Map();
  const byId = new Map(q.options.map(option => [option.id, option]));
  let start = lines.length;
  for (let i = lines.length - 1; i >= 0 && items.size < byId.size; i--) {
    if (!lines[i].trim()) continue;
    const match = lines[i].match(/^\s*(\d+)[.)]\s+(.+?)\s*$/);
    if (!match) return q;
    const [, id, label] = match;
    const option = byId.get(id);
    if (!option || items.has(id) || (option.text.trim() && option.text.trim() !== label)) return q;
    items.set(id, label);
    start = i;
  }
  if (items.size !== byId.size) return q;
  const prompt = lines.slice(0, start).join('\n').trimEnd();
  // Avoid treating the tail of a longer numbered list as the answer bank.
  if (/^\s*\d+[.)]\s+.+$/.test(prompt.split('\n').at(-1))) return q;
  return { ...q, prompt, options: q.options.map(option => ({ ...option, text: option.text.trim() ? option.text : items.get(option.id) })) };
}

export function validatePack(pack) {
  if (pack?.version !== 1 || !Array.isArray(pack.tests) || !pack.tests.length || pack.tests.length > 100) throw Error('Файл должен содержать тесты в формате NOO v1.');
  const ids = new Set();
  for (const test of pack.tests) {
    if (!idPattern.test(test.id) || ids.has(test.id) || !Object.hasOwn(subjects, test.subject) || !isLabel(test.title) || !isLabel(test.chapter) || !isSource(test.sourceWork, 'assigned-works/') || !isSource(test.sourceLesson, 'courses/') || !Array.isArray(test.questions) || !test.questions.length || test.questions.length > 500) throw Error(`Проверь данные теста «${test.title || 'без названия'}».`);
    if (['section', 'topic', 'workTitle'].some(field => test[field] != null && !isLabel(test[field]))) throw Error(`Проверь раздел и тему теста «${test.title}».`);
    ids.add(test.id);
    const links = new Set();
    for (const [index, q] of test.questions.entries()) {
      const validImages = isImageList(q.images);
      const hasOptions = ['multi','single','order','match'].includes(q.kind);
      if (q.n !== index + 1 || !kinds.includes(q.kind) || (!isLabel(q.prompt) && !q.images?.length) || !isSource(q.source, 'assigned-works/') || !q.source.startsWith(test.sourceWork + '/') || !/^[A-Za-z0-9-]+$/.test(q.source.slice(test.sourceWork.length + 1)) || links.has(q.source) || !validImages || (hasOptions && !choices(q.options)) || (q.kind === 'match' && !choices(q.rows)) || (q.kind === 'order' && (!Number.isInteger(q.slots) || q.slots < 2 || q.slots > q.options.length)) || (q.expected != null && (!Array.isArray(q.expected) || !q.expected.length || !q.expected.every(isLabel)))) throw Error(`Проверь задание №${index + 1} теста «${test.title}».`);
      if (q.review && (!q.expected?.length || !isLabel(q.review.text) || !isImageList(q.review.images) || (q.review.note != null && !isLabel(q.review.note)) || (q.review.positions && (!choices(q.review.positions) || !q.review.positions.every(item => isLabel(item.text)))))) throw Error(`Проверь разбор задания №${index + 1} теста «${test.title}».`);
      links.add(q.source);
    }
  }
  return pack;
}

const key = q => q.source.split('/').at(-1);
export function readAnswer(test, q, state) { return state[test.id]?.answers?.[key(q)]; }
export function saveAnswer(test, q, state, value, checked = false) {
  state[test.id] ??= { answers: {} };
  state[test.id].answers[key(q)] = { value, at: Date.now(), ...(checked ? { checked: true } : {}) };
  state[test.id].last = q.n;
}

export function answerText(q, value) {
  if (q.kind === 'match') return q.rows.map(row => value?.[row.id] || '').join('');
  if (Array.isArray(value)) return value.filter(Boolean).join('');
  return String(value ?? '').trim();
}

export function isAnswered(q, value) {
  if (q.kind === 'match') return q.rows.every(row => value?.[row.id]);
  if (q.kind === 'order') return value?.filter(Boolean).length === q.slots;
  return Boolean(answerText(q, value));
}

const normalized = text => String(text).toLocaleLowerCase('ru').replace(/\s+/g,'').replace(',', '.');
// Compare with all equally close accepted keys, so a valid alternative is not marked wrong.
export function reviewChoiceStatus(q, value) {
  if (q.kind === 'single' && typeof value === 'string') value = [value];
  if (!['multi', 'single'].includes(q.kind) || !Array.isArray(value) || !value.length || !q.expected?.length) return null;
  const ids = q.options.map(option => normalized(option.id));
  const universe = new Set(ids);
  if (universe.size !== ids.length || ids.some(id => [...id].length !== 1)) return null;
  const selected = new Set(value.map(normalized));
  if ([...selected].some(id => !universe.has(id))) return null;
  const keys = q.expected.map(entry => [...normalized(entry)]);
  if (keys.some(key => !key.length || q.kind === 'single' && key.length !== 1 || new Set(key).size !== key.length || key.some(id => !universe.has(id)))) return null;
  const scored = keys.map(key => {
    const accepted = new Set(key);
    const distance = ids.filter(id => accepted.has(id) !== selected.has(id)).length;
    return { accepted, distance };
  });
  const min = Math.min(...scored.map(key => key.distance));
  const closest = scored.filter(key => key.distance === min);
  return new Map(q.options.map((option, index) => {
    const id = ids[index];
    const anyCorrect = closest.some(key => key.accepted.has(id));
    const alwaysCorrect = closest.every(key => key.accepted.has(id));
    const status = selected.has(id)
      ? alwaysCorrect ? 'correct' : anyCorrect ? 'alternative' : 'wrong'
      : alwaysCorrect ? 'missed' : anyCorrect ? 'optional' : '';
    return [option.id, status];
  }));
}

export function reviewPositionStatus(q, value) {
  if (!['match', 'order'].includes(q.kind) || !value || !q.expected?.length || !isAnswered(q, value)) return null;
  const rows = q.kind === 'match' ? q.rows : Array.from({ length: q.slots }, (_, index) => ({ id: String(index), label: String(index+1) }));
  const byId = new Map(q.options.map(option => [normalized(option.id), option.id]));
  if (byId.size !== q.options.length || [...byId.keys()].some(id => [...id].length !== 1)) return null;
  const chosen = rows.map(row => normalized(value[row.id]));
  if (chosen.some(id => !byId.has(id))) return null;
  const keys = q.expected.map(entry => [...normalized(entry)]);
  if (keys.some(key => key.length !== rows.length || key.some(id => !byId.has(id)))) return null;
  const scored = keys.map(key => ({ key, distance: key.filter((id,index) => id !== chosen[index]).length }));
  const nearest = Math.min(...scored.map(entry => entry.distance));
  const closest = scored.filter(entry => entry.distance === nearest);
  return rows.map((row, index) => {
    const allowed = [...new Set(closest.map(entry => entry.key[index]))];
    const current = chosen[index];
    const status = !allowed.includes(current) ? 'wrong' : allowed.length > 1 ? 'alternative' : 'correct';
    return { row, chosen: byId.get(current), allowed: allowed.map(id => byId.get(id)), status };
  });
}

export function checkAnswer(q, value) {
  if (!q.expected?.length || !isAnswered(q, value)) return null;
  const actual = normalized(answerText(q, value));
  const ordered = s => [...s].sort().join('');
  return q.expected.some(entry => q.kind === 'multi' ? ordered(normalized(entry)) === ordered(actual) : normalized(entry) === actual);
}

const database = new Promise((resolve, reject) => {
  const request = indexedDB.open('noo-practice', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('tests', { keyPath: 'id' });
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

export async function savedTests() {
  const db = await database;
  return new Promise((resolve, reject) => {
    const request = db.transaction('tests').objectStore('tests').getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function storeTests(tests) {
  const db = await database;
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('tests', 'readwrite');
    for (const test of tests) transaction.objectStore('tests').put(test);
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error);
  });
}

export function makeReport(test, state) {
  const answers = [];
  for (const q of test.questions) {
    const value = readAnswer(test, q, state)?.value;
    if (isAnswered(q, value)) answers.push({ number: q.n, url: q.source, answer: answerText(q, value) });
  }
  return { format: 'noo-practice-answers-v1', course: subjects[test.subject].name, chapter: test.chapter, test: test.title, sourceLesson: test.sourceLesson, sourceWork: test.sourceWork, total: test.questions.length, answers };
}
