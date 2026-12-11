import './stars.js';
import { subjects, catalog, coursePath, validatePack, orderQuestionForDisplay, savedTests, storeTests, readAnswer, saveAnswer, isAnswered, answerText, checkAnswer, reviewChoiceStatus, reviewPositionStatus, makeReport } from './data.js';
import { startSync, mergeAnswers } from './sync.js';

const view = document.querySelector('#view');
const modal = document.querySelector('#modal');
const filePicker = document.querySelector('#pack-file');
const toast = document.querySelector('#toast');
const STORAGE = 'noo-practice-progress-v1';
const FOCUS_SETTING = 'noo-practice-focus-mode';
let tests = new Map();
let state = {};
let activeSlot = '';
let picked = '';
let grade = null;
let focusMode = false;
try { focusMode = localStorage.getItem(FOCUS_SETTING) === '1'; } catch { /* use the default */ }
let reviewOpen = false;
let drawerOpen = !matchMedia('(max-width: 650px)').matches;
let drag;
let ignoreClick = false;
let toastTimer;
let sync;
let keyboardMode = 'letters';
let wordShift = true;
let letterHold;
let heldLetter;
try { state = JSON.parse(localStorage.getItem(STORAGE) || '{}'); } catch { state = {}; }

const paths = {
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  back: '<path d="M20 12H5m6-6-6 6 6 6"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  file: '<path d="M7 3h7l4 4v14H7zM14 3v5h4M10 12h5m-5 4h5"/>',
  shift: '<path d="m4 12 8-8 8 8h-4v7H8v-7z"/>',
  erase: '<path d="M20 6H9l-6 6 6 6h11a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1Z"/><path d="m12 9 6 6m0-6-6 6"/>',
  smile: '<circle cx="12" cy="12" r="8"/><path d="M8.5 13.5a4 4 0 0 0 7 0M9 10h.01m6 0h.01"/>',
  enter: '<path d="M20 5v6a4 4 0 0 1-4 4H4m5-5-5 5 5 5"/>',
  bio: '<path d="M7 3c0 10 10 8 10 18M17 3c0 10-10 8-10 18M8 5h8M9 8h6M9 16h6M8 19h8"/>',
  chem: '<path d="M9 3h6m-5 0v7l-6 9a1.2 1.2 0 0 0 1 2h14a1.2 1.2 0 0 0 1-2l-6-9V3M7 15h10m-5 2h.01m3 2h.01"/>',
  ru: '<path d="M3 19 8 5l5 14M5 14h6m9 5-3-7-3 7m1-3h4"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
};
const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || ''}</svg>`;
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const textBlocks = value => String(value ?? '').trim().split(/\n\s*\n/).filter(Boolean).map(block => `<p>${esc(block).replaceAll('\n','<br>')}</p>`).join('');
const route = () => location.hash.slice(1).split('/');
const quizLink = (test, n) => `#test/${test.id}/${n}`;
const courseLink = subject => `#courses/${subject}`;
const cloudEnabled = Boolean(document.querySelector('meta[name="noo-sync"]'));
const studyReviews = JSON.parse(document.querySelector('#study-reviews')?.textContent || '{}');

function withReview(q) {
  const builtIn = q && !q.review && studyReviews[q.source];
  return builtIn ? { ...q, ...builtIn } : q;
}
const bar = (done,total) => `<div class="bar" role="progressbar" aria-label="Заполнено" aria-valuemin="0" aria-valuemax="${total || 1}" aria-valuenow="${done}"><span style="width:${total ? 100*done/total : 0}%"></span></div>`;
const questionsLabel = n => `${n} ${n%100>=11 && n%100<=14 ? 'заданий' : ['заданий','задание','задания','задания','задания'][n%10] || 'заданий'}`;
const testsLabel = n => `${n} ${n%100>=11 && n%100<=14 ? 'тестов' : ['тестов','тест','теста','теста','теста'][n%10] || 'тестов'}`;
const descriptions = { multi: 'Выбор вариантов', single: 'Один вариант', order: 'Последовательность', match: 'Соответствие', number: 'Числовой ответ', word: 'Ответ словами' };
const control = (label, action, style='outline', data='') => `<button type="button" class="button ${style}" data-action="${action}" ${data}>${label}</button>`;
const subjectIcon = id => `<span class="subject-icon">${icon(subjects[id].icon)}</span>`;
const arrow = () => `<span class="arrow">${icon('arrow')}</span>`;

function announce(message) {
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 4200);
}

function progress(test) {
  return test.questions.filter(q => isAnswered(q, readAnswer(test, q, state)?.value)).length;
}

function continueNumber(test) { return test.questions[state[test.id]?.last - 1]?.n || 1; }

function courseCard(id, note) {
  const subject = subjects[id];
  return `<a class="subject" href="${courseLink(id)}" data-tone="${id}">${subjectIcon(id)}<span><span class="subject-title">${esc(subject.name)}</span><small>${esc(note)}</small></span>${arrow()}</a>`;
}

function groupBy(rows, key) {
  const groups = new Map();
  for (const row of rows) {
    const label = key(row);
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(row);
  }
  return groups;
}

function courseSections(subject) {
  const entries = new Map(catalog.map(test => [test.id, test]));
  for (const test of tests.values()) entries.set(test.id, { ...entries.get(test.id), ...test });
  const rows = [...entries.values()].filter(test => test.subject === subject).map(test => {
    const total = test.questions?.length || 0;
    const done = total ? progress(test) : 0;
    const completed = Boolean(total && done === total);
    const time = completed ? Math.max(...test.questions.map(q => readAnswer(test, q, state)?.at || 0)) : test.addedAt || 0;
    return { test, total, done, completed, time, ...coursePath(test) };
  }).sort((a, b) => Number(a.completed) - Number(b.completed) || Number(!a.total) - Number(!b.total) || b.time - a.time);
  return groupBy(rows, item => item.section);
}

function courseTest({ test, total, done, completed }) {
  const title = test.workTitle || `Тест · ${test.title}`;
  const status = completed ? 'Пройдено' : done ? `${done} из ${total} заполнено` : questionsLabel(total);
  if (!total) return `<li class="course-test pending"><span>${esc(test.status || 'Пакет заданий ещё не загружен')}</span></li>`;
  return `<li class="course-test"><a href="${quizLink(test, continueNumber(test))}">${icon(completed ? 'check' : 'file')}<span>${esc(title)}</span><span class="course-meta">${esc(status)}</span>${icon('chevron')}</a></li>`;
}

function courseThemes(rows, selectedTopic) {
  return [...groupBy(rows, item => item.topic)].map(([topic, items]) =>
    `<details class="course-theme" ${items.some(item => item.total) || encodeURIComponent(topic) === selectedTopic ? 'open' : ''}><summary>${icon('chevron')}<span>${esc(topic)}</span><span class="course-meta">${items.some(item => item.total) ? testsLabel(items.filter(item => item.total).length) : 'Без теста'}</span></summary><ul>${items.map(courseTest).join('')}</ul></details>`
  ).join('');
}

function renderCourse(subject, selectedSection, selectedTopic) {
  const sections = [...courseSections(subject)].map(([name, rows]) => {
    const active = rows.filter(row => !row.completed);
    const completed = rows.filter(row => row.completed);
    const selected = encodeURIComponent(name) === selectedSection;
    const showArchive = selected && completed.some(row => encodeURIComponent(row.topic) === selectedTopic);
    const count = rows.filter(row => row.total).length;
    return `<details class="course-section" ${active.length || selected ? 'open' : ''}><summary>${icon('chevron')}<span>${esc(name)}</span>${count ? `<span class="course-meta">${testsLabel(count)}</span>` : ''}</summary><div class="course-branch">${courseThemes(active, selectedTopic)}${completed.length ? `<details class="course-archive" ${showArchive ? 'open' : ''}><summary>${icon('chevron')}<span>Пройденные</span><span class="course-meta">${testsLabel(completed.length)}</span></summary>${courseThemes(completed, selectedTopic)}</details>` : ''}</div></details>`;
  });
  view.innerHTML = `<div class="breadcrumbs"><a href="#courses">Курсы</a><span class="crumb-sep">/</span>${esc(subjects[subject].name)}</div><header class="course-header"><p class="eyebrow">Годовой курс · ЕГЭ 2027</p><h1 class="page-title">${esc(subjects[subject].name)}</h1></header><div class="course-tree">${sections.join('') || '<p class="empty">Импортируй пакет заданий для этого курса.</p>'}</div>`;
}

function renderCourses() {
  const count = [...tests.values()].reduce((sum,test) => sum + test.questions.length, 0);
  view.innerHTML = `<section class="hero"><div class="orbital" aria-hidden="true"><i class="planet"></i><i class="orbit"></i><i class="orbit o2"></i><i class="orbit o3"></i></div><div class="hero-content"><p class="eyebrow">Годовые курсы · ЕГЭ 2027</p><h1>Тесты ЕГЭ<br><span class="accent">из твоих курсов</span></h1><p>${count ? `${questionsLabel(count)} в твоём наборе. Выбери курс, чтобы открыть его темы.` : 'Загрузи пакет заданий, чтобы решать тесты с телефона и возвращаться к ним офлайн.'}</p>${count ? '' : control('Импортировать пакет','import','primary')}</div></section>
    <section class="section" aria-labelledby="course-heading"><div class="section-title"><h2 id="course-heading">Курсы</h2></div><div class="subjects">${Object.keys(subjects).map(id => courseCard(id, testsLabel([...tests.values()].filter(test => test.subject === id).length))).join('')}</div></section>`;
}

function matchBank(q, value) {
  const used = new Set(q.kind === 'order' ? value : undefined);
  const options = q.options.map(opt => used.has(opt.id)
    ? `<button type="button" class="token order-placeholder" disabled aria-hidden="true">${esc(opt.id)}</button>`
    : `<button type="button" class="token" data-action="token" data-value="${esc(opt.id)}" data-draggable="true" aria-pressed="${picked === opt.id}">${esc(opt.id)}</button>`).join('');
  const slots = (q.kind === 'match' ? q.rows : Array.from({length:q.slots},(_,i) => ({ id:String(i), text:'' }))).map((row, i) => {
    const stored = value?.[row.id] || '';
    const label = q.kind === 'match' ? (row.label || row.id) : String(i+1);
    const button = `<button type="button" class="drop-slot ${stored ? 'filled' : ''} ${activeSlot === row.id ? 'active' : ''}" data-action="slot" data-slot="${esc(row.id)}" data-draggable="${Boolean(stored)}" aria-label="${esc(label)} · ${stored ? esc(stored) : 'пусто'}"><span class="slot-label">${esc(label)}</span><span>${esc(stored || '—')}</span></button>`;
    return q.kind === 'match' ? `<div class="match-row">${button}<span>${esc(row.text)}</span></div>` : button;
  }).join('');
  const labels = q.options.filter(opt => opt.text).map(opt => {
    const hidden = used.has(opt.id);
    return `<li value="${Number(opt.id) || 1}"${hidden ? ' class="order-placeholder" aria-hidden="true"' : ''}>${esc(opt.text)}</li>`;
  }).join('');
  return `<div class="sequence-stack"><div class="slot-bank ${q.kind === 'match' ? 'rows' : ''}">${slots}</div>${labels ? `<ol class="mini muted">${labels}</ol>` : ''}${options ? `<div class="token-bank" aria-label="Доступные цифры">${options}</div>` : ''}<p class="mini muted">${q.kind === 'match' ? 'Коснись буквы и цифры или перетащи цифру к букве.' : 'Нажимай цифры по порядку. Чтобы снять цифру, коснись ячейки. Чтобы переставить, перетащи.'}</p></div>`;
}

function wordKeyboard() {
  const key = (label, char, attributes = '') => control(label, 'word-key', 'letter-key', `data-value="${esc(char)}" ${attributes}`);
  const erase = key(icon('erase'), '⌫', 'aria-label="Стереть последний символ" data-function');
  const row = keys => `<div class="letter-row" style="--key-count:${keys.length}">${keys.join('')}</div>`;
  const typed = char => {
    const shown = wordShift ? char.toUpperCase() : char;
    const alternate = { е: 'ё', ь: 'ъ' }[char];
    return key(esc(shown), shown, alternate ? `data-alternate="${wordShift ? alternate.toUpperCase() : alternate}"` : '');
  };
  let rows;
  if (keyboardMode === 'letters') {
    const shift = control(icon('shift'), 'word-shift', 'letter-key', `aria-label="Заглавные буквы" aria-pressed="${wordShift}" data-function`);
    rows = row([...'йцукенгшщзх'].map(typed)) + row([...'фывапролджэ'].map(typed)) + row([shift, ...[...'ячсмитьбю'].map(typed), erase]);
  } else {
    const symbols = keyboardMode === 'symbols' ? ['1234567890', '-/:;()₽&@', '.,?!«»ёъ'] : ['🙂😀😂😊😍😎😅🥳🤔👍👋', '♥💚⭐🔥🎉✨💯✅❌📚🧠', '🙏💪👀💡🎯'];
    rows = symbols.map((line, index) => {
      const keys = [...line].map(char => key(esc(char), char));
      if (index === 2) keys.push(erase);
      return row(keys);
    }).join('');
  }
  const mode = keyboardMode === 'letters' ? 'symbols' : 'letters';
  const emojiMode = keyboardMode === 'emoji' ? 'letters' : 'emoji';
  return `<div class="letter-keyboard" aria-label="Встроенная русская клавиатура">${rows}<div class="letter-actions">${control(mode === 'symbols' ? '123' : 'АБВ','word-mode','letter-key',`data-value="${mode}" aria-label="${mode === 'symbols' ? 'Цифры и знаки' : 'Буквы'}" data-function`)}${control(icon('smile'),'word-mode','letter-key',`data-value="${emojiMode}" aria-label="${emojiMode === 'emoji' ? 'Эмодзи' : 'Вернуться к буквам'}" data-function`)}${key('<span class="keyboard-language">РУ</span>', ' ', 'aria-label="Пробел" data-space')}${control(icon('enter'),'word-enter','letter-key','aria-label="Далее после ответа" data-function')}</div></div>`;
}

function refreshWordKeyboard() {
  const keyboard = document.querySelector('.letter-keyboard');
  if (keyboard) keyboard.outerHTML = wordKeyboard();
}

function stopLetterHold() {
  if (letterHold) clearTimeout(letterHold.timer);
  letterHold = undefined;
}

function startLetterHold(event, key) {
  stopLetterHold();
  const keyboard = key.closest('.letter-keyboard');
  const { pointerId, clientX, clientY } = event;
  const timer = setTimeout(() => {
    if (!key.isConnected) return;
    const bounds = key.getBoundingClientRect();
    const panel = keyboard.getBoundingClientRect();
    const char = key.dataset.alternate;
    const left = Math.min(panel.width - 47, Math.max(4, bounds.left - panel.left));
    keyboard.querySelector('.keyboard-alternate')?.remove();
    keyboard.insertAdjacentHTML('beforeend', `<div class="keyboard-alternate" style="left:${left}px;top:${bounds.top - panel.top - 47}px">${control(esc(char),'word-key','letter-key',`data-value="${esc(char)}"`)}</div>`);
    heldLetter = key;
  }, 450);
  letterHold = { pointerId, clientX, clientY, timer };
}

function renderInput(q, value) {
  if (q.kind === 'order' || q.kind === 'match') return matchBank(q,value);
  if (q.kind === 'number') {
    const keys = '1234567890' + (q.decimal ? ',−' : '');
    return `<output class="answer-buffer" aria-label="Твой ответ">${esc(value || 'Введите ответ')}</output><div class="keypad">${[...keys].map(char => control(esc(char),'key','key',`data-value="${esc(char)}"`)).join('')}${control('⌫','erase','key','aria-label="Стереть последний символ"')}</div>`;
  }
  if (q.kind === 'word') {
    const touchOnly = matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;
    if (!touchOnly) return `<input class="word-entry" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" aria-label="Ответ словами" placeholder="Напиши ответ" value="${esc(value || '')}">`;
    return `<output id="word-buffer" class="answer-buffer" aria-label="Ответ словами">${esc(value || 'Введите ответ')}</output>${wordKeyboard()}`;
  }
  const options = q.options.map(opt => {
    const selected = q.kind === 'multi' ? value?.includes(opt.id) : value === opt.id;
    if (!opt.text) return `<button type="button" class="token" data-action="option" data-value="${esc(opt.id)}" aria-pressed="${Boolean(selected)}">${esc(opt.id)}</button>`;
    return `<button type="button" class="option" data-action="option" data-value="${esc(opt.id)}" aria-pressed="${Boolean(selected)}"><span class="checkbox" aria-hidden="true">${selected ? icon('check') : esc(opt.id)}</span><span class="option-text">${esc(opt.text)}</span></button>`;
  }).join('');
  return `<div class="${q.options.every(opt => !opt.text) ? 'token-bank' : 'option-list'}">${options}</div>`;
}

function renderFigures(images, inReview = false) {
  if (!images?.length) return '';
  const fallback = inReview ? 'Схема с подписями' : 'Иллюстрация к заданию';
  return `<div class="figures"${inReview ? ' aria-label="Подписанные схемы к разбору"' : ''}>${images.map((image,index) => `<button type="button" class="figure-button" data-action="zoom" data-value="${index}"${inReview ? ' data-figure="review"' : ''} aria-label="Увеличить ${inReview ? 'подписанную схему' : 'иллюстрацию'} ${index+1}"><img src="${esc(image.src)}" alt="${esc(image.alt || fallback)}"></button>`).join('')}</div>`;
}

function renderQuiz(test, q) {
  q = orderQuestionForDisplay(q);
  const saved = readAnswer(test,q,state);
  const value = saved?.value;
  grade = saved?.checked ? checkAnswer(q,value) : null;
  reviewOpen = Boolean(reviewOpen && q.review && grade !== null);
  const done = progress(test);
  const { section, topic } = coursePath(test);
  const backToSection = `${courseLink(test.subject)}/${encodeURIComponent(section)}/${encodeURIComponent(topic)}`;
  view.innerHTML = `<div class="breadcrumbs"><a href="#courses">Курсы</a><span class="crumb-sep">/</span><a href="${courseLink(test.subject)}">${esc(subjects[test.subject].name)}</a><span class="crumb-sep">/</span><a href="${backToSection}">${esc(section)}</a></div>
    <header class="quiz-head"><div><h1 class="page-title">${esc(test.title)}</h1><p class="muted quiz-total" ${focusMode ? 'hidden' : ''}>${esc(questionsLabel(test.questions.length))}</p></div><a class="button outline small" href="#report/${test.id}">Сводка ${icon('arrow')}</a></header>
    <div class="quiz-layout${focusMode ? ' focus-mode' : ''}${reviewOpen ? ' review-layout' : ''}"><article class="question" tabindex="-1" aria-labelledby="question-title"><header class="question-top"><span id="question-title">${focusMode ? 'Задание' : `Задание ${q.n}`}</span><div class="question-tools">${q.review ? `<div class="review-tabs" role="group" aria-label="Вид задания">${control('Задание','review-view','ghost small',`data-value="question" aria-pressed="${!reviewOpen}"`)}${control('Разбор','review-view','ghost small',`data-value="review" aria-keyshortcuts="Space" aria-pressed="${reviewOpen}" ${grade === null ? 'disabled title="Сначала проверь ответ"' : ''}`)}</div>` : `<span class="question-kind">${descriptions[q.kind]}</span>`}${control('Фокус', 'toggle-focus', 'outline small focus-toggle', `aria-pressed="${focusMode}" title="${focusMode ? 'Вернуть номер и счётчик заданий' : 'Скрыть номер и счётчик заданий'}"`)}</div></header><div class="question-body">
    ${reviewOpen ? renderReview(q, value) : `
    ${q.prompt ? `<div class="condition">${textBlocks(q.prompt)}</div>` : ''}${renderFigures(q.images)}
    <div class="answer-area" id="answer-input">${renderInput(q,value)}</div><div class="answer-actions" id="answer-actions">${answerActions(q,value)}</div>`}</div>
    <div class="quiz-controls">${q.n>1 ? `<a class="button outline" aria-keyshortcuts="ArrowLeft" href="${quizLink(test,q.n-1)}">${icon('back')} Назад</a>` : '<span></span>'}${q.n<test.questions.length ? `<a class="button primary" aria-keyshortcuts="ArrowRight" href="${quizLink(test,q.n+1)}">Следующее ${icon('arrow')}</a>` : `<a class="button primary" href="#report/${test.id}">К сводке ${icon('arrow')}</a>`}</div></article>
    <aside class="question-nav" ${focusMode ? 'hidden' : ''}><details ${drawerOpen ? 'open' : ''}><summary>Задания <span class="count-label" id="done-count">${done} / ${test.questions.length}</span></summary>${bar(done,test.questions.length)}<nav class="number-grid" aria-label="Номера заданий">${test.questions.map(entry => `<a class="number ${isAnswered(entry,readAnswer(test,entry,state)?.value) ? 'answered' : ''}" data-n="${entry.n}" ${entry.n===q.n ? 'aria-current="page"' : ''} href="${quizLink(test,entry.n)}">${entry.n}</a>`).join('')}</nav></details></aside></div>`;
  view.querySelector('.question-nav details').addEventListener('toggle', event => { drawerOpen = event.target.open; });
  if (drawerOpen && !focusMode) {
    const current = view.querySelector('.number[aria-current]');
    const grid = current.parentElement;
    grid.scrollTop = Math.max(0,current.offsetTop - grid.offsetTop - 48);
  }
}

const sentenceReader = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('ru', { granularity: 'sentence' }) : null;

function reviewParagraphs(text) {
  const source = String(text ?? '').trim();
  // Preserve deliberate line breaks and avoid reflowing short explanations.
  if (!sentenceReader || source.includes('\n') || source.length <= 180) return textBlocks(source);
  const paragraphs = [];
  let current = '';
  for (const { segment } of sentenceReader.segment(source)) {
    const next = segment.trim();
    if (!next) continue;
    if (current && current.length + next.length + 1 > 160) {
      paragraphs.push(current);
      current = '';
    }
    current = current ? `${current} ${next}` : next;
  }
  if (current) paragraphs.push(current);
  return textBlocks(paragraphs.join('\n\n'));
}

const reviewChoiceLabels = { correct: 'Выбрано верно', wrong: 'Выбрано ошибочно', missed: 'Верный вариант пропущен', alternative: 'Допустимый вариант', optional: 'Допустимая замена' };

function reviewRow(id, title, badge, detail, kind) {
  return `<div class="review-choice"${kind ? ` data-choice-status="${kind}"` : ''}><dt>${esc(id)}</dt><dd>${title ? `<p class="review-choice-title">${esc(title)}</p>` : ''}${badge ? `<span class="review-choice-badge">${esc(badge)}</span>` : ''}${detail ? textBlocks(detail) : ''}</dd></div>`;
}

function renderReview(q, value) {
  const status = reviewChoiceStatus(q, value);
  const positionStatus = reviewPositionStatus(q, value);
  const positions = q.review.positions || [];
  const details = new Map(positions.map(item => [item.id, item.text]));
  let entries = '';
  if (status) {
    entries = q.options.map(option => {
      const kind = status.get(option.id);
      const detail = details.get(option.id);
      const title = option.text?.trim() !== detail?.trim() ? option.text : '';
      return reviewRow(option.id, title, reviewChoiceLabels[kind], detail, kind);
    }).join('');
  } else if (positionStatus) {
    entries = positionStatus.map(({ row, chosen, allowed, status: kind }) => {
      const detail = q.kind === 'match' ? details.get(row.id) : (allowed.length === 1 ? details.get(allowed[0]) : details.get(chosen));
      const badge = kind === 'wrong' ? `Твой ответ: ${chosen} · Верно: ${allowed.join(' или ')}` : `${reviewChoiceLabels[kind]}: ${chosen}`;
      const title = q.kind === 'match' ? row.text : q.options.find(option => option.id === (allowed.length === 1 ? allowed[0] : chosen))?.text;
      return reviewRow(row.label || row.id, title?.trim() !== detail?.trim() ? title : '', badge, detail, kind);
    }).join('');
  } else {
    entries = positions.map(item => `<div><dt>${esc(item.id)}</dt><dd>${textBlocks(item.text)}</dd></div>`).join('');
  }
  const wholeAnswer = !status && !positionStatus ? answerText(q,value) : '';
  const grade = wholeAnswer ? checkAnswer(q,value) : null;
  const key = q.expected.length <= 3 ? q.expected.join(' / ') : q.expected[0];
  const variants = q.expected.length > 3 ? `<details class="review-variants"><summary>Другие допустимые ответы</summary><p>${esc(q.expected.slice(1).join(' / '))}</p></details>` : '';
  return `<section class="question-review" aria-label="Разбор задания">
    <p class="review-key"><strong>Ответ</strong> <span>${esc(key)}</span></p>
    ${grade !== null ? `<p class="review-your-answer" data-choice-status="${grade ? 'correct' : 'wrong'}"><strong>Твой ответ:</strong> ${esc(wholeAnswer)} <span class="review-choice-badge">${grade ? 'Верно' : 'Неверно'}</span></p>` : ''}
    <div class="review-block">${reviewParagraphs(q.review.text)}</div>
    ${renderFigures(q.review.images, true)}
    ${entries ? `<div class="review-block"><dl>${entries}</dl></div>` : ''}
    ${q.review.note ? `<aside class="review-block review-note"><h3>Важно</h3>${textBlocks(q.review.note)}</aside>` : ''}
    ${variants}</section>`;
}

function answerActions(q,value) {
  return `${control('Очистить','clear','ghost small',answerText(q,value) ? '' : 'disabled')}${q.expected?.length ? control('Проверить задание','check','outline small',isAnswered(q,value) ? '' : 'disabled') : ''}<span class="feedback mini" role="status" ${grade === null ? '' : `data-state="${grade ? 'correct' : 'wrong'}"`}>${grade === null ? '' : grade ? 'Верно' : 'Пока неверно'}</span>`;
}

function renderReport(test) {
  const report = makeReport(test,state);
  const marked = test.questions.map(q => checkAnswer(withReview(q),readAnswer(test,q,state)?.value)).filter(value => value !== null);
  const missing = test.questions.filter(q => !isAnswered(q,readAnswer(test,q,state)?.value));
  view.innerHTML = `<div class="breadcrumbs"><a href="#courses">Курсы</a><span class="crumb-sep">/</span><a href="${quizLink(test,continueNumber(test))}">${esc(test.title)}</a></div><div class="section-title"><h1 class="page-title">Сводка</h1></div><section class="summary"><h2>${esc(test.title)}</h2><p>Заполнено ${report.answers.length} из ${report.total}</p>${bar(report.answers.length,report.total)}<p class="muted mini">${marked.length ? `Локальная проверка по ключу: ${marked.filter(Boolean).length} из ${marked.length}.` : 'Баллы появятся в НОО после сдачи работы.'}</p><div class="summary-actions">${control(`${icon('copy')} Скопировать для Dot`,'copy-report','primary',report.answers.length ? '' : 'disabled')}${control('Скачать ответы','download-report','outline',report.answers.length ? '' : 'disabled')}</div></section>
    ${report.answers.length ? `<section class="summary"><h2>Твои ответы</h2><ul>${report.answers.map(entry => `<li><a href="${quizLink(test,entry.number)}">№${entry.number} <strong>${esc(entry.answer)}</strong></a></li>`).join('')}</ul></section>` : ''}
    <section class="summary"><h2>К заданиям</h2>${missing.length ? `<p class="muted mini">Пропущено: ${missing.map(q=>`<a href="${quizLink(test,q.n)}">${q.n}</a>`).join(', ')}</p>` : ''}<div class="summary-actions"><a class="button outline" href="${quizLink(test,missing[0]?.n || continueNumber(test))}">Вернуться к тесту</a></div></section>`;
}

function renderProgress() {
  const solved = [...tests.values()].reduce((acc,test) => acc+progress(test),0);
  const courses = Object.keys(subjects).map(id => {
    const loaded = [...tests.values()].filter(test => test.subject === id);
    const completed = loaded.filter(test => progress(test) === test.questions.length).length;
    return courseCard(id, `Пройдено ${completed} из ${loaded.length}`);
  }).join('');
  view.innerHTML = `<div class="section-title"><h1 class="page-title">Прогресс</h1></div><section class="help-card"><h2>${esc(questionsLabel(solved))} заполнено</h2>${tests.size ? `<div class="subjects">${courses}</div>` : '<p class="muted">Импортируй пакет, чтобы приступить к заданиям.</p>'}<div class="summary-actions">${control('Импортировать пакет','import')}${control('Скачать резервную копию','backup','outline',tests.size ? '' : 'disabled')}</div></section><section class="help-card"><h2>На iPhone</h2><p class="install-copy">Открой сайт в Safari и выбери «Поделиться» → «На экран Домой». ${cloudEnabled ? 'Войди в тот же аккаунт ChatGPT, чтобы загрузить задания и прогресс. Когда сайт загрузится, ими можно пользоваться офлайн.' : 'Открой приложение с иконки и импортируй пакет заданий.'}</p></section><section class="help-card"><h2>Перенос в NOO через Dot</h2><p class="install-copy">В сводке теста нажми «Скопировать для Dot» и вставь текст в чат Dot. В сводке есть ссылки на конкретные задания.</p></section>`;
}

function render() {
  const [page,id,n,topic] = route();
  const test = tests.get(id);
  const practiceTheme = Boolean(test && (page === 'test' || page === 'report'));
  if (document.body.classList.contains('practice-theme') !== practiceTheme) {
    document.body.classList.toggle('practice-theme', practiceTheme);
    document.querySelector('meta[name="theme-color"]').content = getComputedStyle(document.body).getPropertyValue('--bg').trim();
  }
  document.querySelectorAll('[data-nav]').forEach(a => {
    if ((page==='progress' ? 'progress' : 'courses') === a.dataset.nav) a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  });
  if (page === 'test' && test) renderQuiz(test,withReview(test.questions[Number(n)-1] || test.questions[0]));
  else if (page === 'report' && test) renderReport(test);
  else if (page === 'progress') renderProgress();
  else if (page === 'courses' && Object.hasOwn(subjects,id)) renderCourse(id,n,topic);
  else renderCourses();
}

function current() {
  const [page,id,n] = route();
  const test = tests.get(id);
  return [test,page === 'test' ? withReview(test?.questions[Number(n)-1] || test?.questions[0]) : null];
}

function persist() {
  try { localStorage.setItem(STORAGE,JSON.stringify(state)); }
  catch { announce('Браузер не смог сохранить прогресс. Скачай резервную копию.'); }
}

function write(test,q,value,redraw=true) {
  saveAnswer(test,q,state,value);
  grade = null;
  persist();
  sync?.schedule();
  redrawAnswer(test,q,value,redraw);
}

function redrawAnswer(test,q,value,redraw=true) {
  if (redraw) document.querySelector('#answer-input').innerHTML = renderInput(orderQuestionForDisplay(q),value);
  document.querySelector('#answer-actions').innerHTML = answerActions(q,value);
  const review = document.querySelector('[data-action="review-view"][data-value="review"]');
  if (review) {
    review.disabled = grade === null;
    review.title = grade === null ? 'Сначала проверь ответ' : '';
  }
  const done = progress(test);
  const panel = document.querySelector('.question-nav');
  panel.querySelector('#done-count').textContent = `${done} / ${test.questions.length}`;
  panel.querySelector('.bar').outerHTML = bar(done,test.questions.length);
  panel.querySelector(`[data-n="${q.n}"]`).classList.toggle('answered', Boolean(isAnswered(q,value)));
}

function applySlot(test,q,id,token,from = '') {
  const old = readAnswer(test,q,state)?.value;
  const values = q.kind === 'order' ? Array.from({length:q.slots},(_,i) => old?.[i] || '') : {...old};
  if (from && from !== id) values[from] = q.kind === 'order' ? values[id] || '' : '';
  if (q.kind === 'order' && token) {
    const previous = values.indexOf(token);
    if (previous !== -1 && String(previous) !== id) values[previous] = values[id] || '';
  }
  values[id] = token;
  activeSlot = '';
  picked = '';
  write(test,q,values);
}

function openDialog(title,content) {
  modal.innerHTML = `<div class="dialog-header"><strong>${esc(title)}</strong>${control('Закрыть','close','outline small')}</div>${content}`;
  if (!modal.open) modal.showModal();
}

function download(name,value) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}));
  const link = document.createElement('a');
  link.download = name;
  link.href = url;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url),2000);
}

function dotText(report) {
  return `Dot, перенеси мои ответы в черновик работы НОО. Открой sourceLesson через соответствующий годовой курс, затем «К работе». Сверь тему и sourceWork. Для каждой строки открой её url, сверь номер в сетке и введи ровно мой answer в поле ответа. Сохрани как черновик по интерфейсу НОО. Пропущенные номера не заполняй. При несовпадении ссылки, номера или существующем отличающемся ответе остановись и скажи, что увидел. Не сдавай работу и не нажимай «Завершить», «Отправить» или «Сдать». Сверь сохранённые значения и сообщи список перенесённых номеров.\n\n${JSON.stringify(report,null,2)}`;
}

async function copyReport(test) {
  const message = dotText(makeReport(test,state));
  try { await navigator.clipboard.writeText(message); announce('Ответы и инструкция для Dot скопированы.'); }
  catch { openDialog('Ответы для Dot','<textarea aria-label="Текст для Dot" readonly></textarea>'); modal.querySelector('textarea').value = message; modal.querySelector('textarea').select(); }
}

function setUrl(hash) { location.hash = hash; }

document.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || modal.open) return;
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest('input, textarea, select, [role="textbox"], [role="combobox"]') || target?.isContentEditable) return;
  const [test, q] = current();
  if (!q) return;
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    const next = q.n + (event.key === 'ArrowLeft' ? -1 : 1);
    if (next < 1 || next > test.questions.length) return;
    event.preventDefault();
    if (!event.repeat) setUrl(quizLink(test, next));
    return;
  }
  if (event.key === ' ') {
    if (target?.closest('button, summary, [role="button"], [role="checkbox"]') || !q.review || !readAnswer(test,q,state)?.checked) return;
    const mode = reviewOpen ? 'question' : 'review';
    const tab = view.querySelector(`[data-action="review-view"][data-value="${mode}"]`);
    if (!tab || tab.disabled) return;
    event.preventDefault();
    if (!event.repeat) tab.click();
    return;
  }
  if (reviewOpen) return;
  const input = view.querySelector('#answer-input');
  if (!input) return;
  let keyButton;
  const byValue = (action, key) => [...input.querySelectorAll(`[data-action="${action}"]`)].find(button => button.dataset.value === key);
  if (q.kind === 'number') {
    if (event.key === 'Backspace') keyButton = input.querySelector('[data-action="erase"]');
    else keyButton = byValue('key', { '.': ',', '-': '−' }[event.key] || event.key);
  } else if (/^[0-9]$/.test(event.key)) {
    const action = q.kind === 'single' || q.kind === 'multi' ? 'option' : 'token';
    keyButton = byValue(action, event.key);
  }
  if (!keyButton || keyButton.disabled) return;
  event.preventDefault();
  if (!event.repeat) keyButton.click();
});


document.addEventListener('click', event => {
  const button = event.target.closest('[data-action]');
  if (!button || ignoreClick) return;
  const { action, value: id, slot } = button.dataset;
  const [test,q] = current();
  const value = q && readAnswer(test,q,state)?.value;
  switch (action) {
    case 'import': filePicker.click(); break;
    case 'close': modal.close(); break;
    case 'toggle-focus': {
      if (!q) break;
      focusMode = !focusMode;
      try { localStorage.setItem(FOCUS_SETTING, focusMode ? '1' : '0'); } catch { /* still applies until reload */ }
      view.querySelector('.quiz-layout').classList.toggle('focus-mode', focusMode);
      view.querySelector('#question-title').textContent = focusMode ? 'Задание' : `Задание ${q.n}`;
      view.querySelector('.question-nav').hidden = focusMode;
      view.querySelector('.quiz-total').hidden = focusMode;
      button.setAttribute('aria-pressed', String(focusMode));
      button.title = focusMode ? 'Вернуть номер и счётчик заданий' : 'Скрыть номер и счётчик заданий';
      break;
    }
    case 'backup': download('NOO-резервная-копия.json',{version:1,tests:[...tests.values()],progress:state}); break;
    case 'copy-report': if (test) void copyReport(test); break;
    case 'download-report': if (test) download(`NOO-${test.id}-answers.json`,makeReport(test,state)); break;
    case 'zoom': {
      const image = (button.dataset.figure === 'review' ? q?.review?.images : q?.images)?.[Number(id)];
      if (!image) break;
      openDialog('Иллюстрация',`<div class="zoom-controls">${control('Уменьшить','zoom-size','outline small','data-value="-50"')}${control('Увеличить','zoom-size','outline small','data-value="50"')}</div><div class="image-scroll" tabindex="0" aria-label="Просмотр увеличенного рисунка"><img src="${esc(image.src)}" alt="${esc(image.alt)}" style="width:100%"></div>`);
      break;
    }
    case 'zoom-size': {
      const zooImage = modal.querySelector('.image-scroll img');
      if (zooImage) zooImage.style.width = `${Math.max(100,Math.min(350,parseInt(zooImage.style.width,10)+Number(id)))}%`;
      break;
    }
    case 'option': {
      if (!q) break;
      if (q.kind === 'single') write(test,q,value === id ? '' : id);
      else {
        const selected = new Set(value || []);
        if (selected.has(id)) selected.delete(id); else selected.add(id);
        write(test,q,q.options.map(opt => opt.id).filter(opt => selected.has(opt)));
      }
      document.querySelectorAll('[data-action="option"]').forEach(el => { if (el.dataset.value === id) el.focus({preventScroll:true}); });
      break;
    }
    case 'key': if (q) write(test,q,(value || '').concat(id === '−' ? '-' : id).slice(0,20)); break;
    case 'erase': if (q) write(test,q,(value || '').slice(0,-1)); break;
    case 'word-key': {
      if (!q) break;
      if (button === heldLetter) { heldLetter = undefined; break; }
      heldLetter = undefined;
      document.querySelector('.keyboard-alternate')?.remove();
      const old = value || '';
      const next = (id === '⌫' ? [...old].slice(0, -1) : [...(old + id)].slice(0, 200)).join('');
      write(test,q,next,false);
      document.querySelector('#word-buffer').textContent = next || 'Введите ответ';
      if (keyboardMode === 'letters' && wordShift && /[а-яё]/i.test(id)) { wordShift = false; refreshWordKeyboard(); }
      break;
    }
    case 'word-shift': wordShift = !wordShift; refreshWordKeyboard(); break;
    case 'word-mode': keyboardMode = id; refreshWordKeyboard(); break;
    case 'word-enter':
      if (q && value?.trim()) setUrl(q.n < test.questions.length ? quizLink(test, q.n + 1) : `#report/${test.id}`);
      break;
    case 'clear': if (q) { picked=''; activeSlot=''; keyboardMode='letters'; wordShift=true; write(test,q,q.kind==='order' ? [] : q.kind==='match' ? {} : q.kind==='multi' ? [] : ''); } break;
    case 'check':
      if (q) {
        grade=checkAnswer(q,value);
        if (grade !== null) {
          saveAnswer(test,q,state,value,true);
          persist();
          sync?.schedule();
        }
        redrawAnswer(test,q,value,false);
      }
      break;
    case 'review-view':
      if (q && (id === 'question' || (q.review && readAnswer(test,q,state)?.checked))) {
        reviewOpen = id === 'review';
        renderQuiz(test,q);
        showQuestionStart(reviewOpen);
      }
      break;
    case 'token': {
      if (!q) break;
      const available = activeSlot || (q.kind==='order' ? String(Array.from({length:q.slots},(_,i) => !value?.[i]).indexOf(true)) : '');
      if (available && available !== '-1') applySlot(test,q,available,id);
      else { picked=picked===id ? '' : id; redrawAnswer(test,q,value); }
      break;
    }
    case 'slot':
      if (!q) break;
      if (picked) applySlot(test,q,slot,picked);
      else if (activeSlot===slot || (q.kind === 'order' && value?.[slot])) applySlot(test,q,slot,'');
      else { activeSlot=slot; redrawAnswer(test,q,value); }
      break;
  }
});

document.addEventListener('pointerdown', event => {
  const letter = event.target.closest('[data-alternate]');
  if (letter && event.button === 0) startLetterHold(event, letter);
  const el = event.target.closest('[data-draggable="true"]');
  if (!el || event.button!==0) return;
  const [test,q] = current();
  const from = el.dataset.slot || '';
  const value = from ? readAnswer(test,q,state)?.value?.[from] : el.dataset.value;
  if (value) drag = { startX:event.clientX, startY:event.clientY, value, from, pointer:event.pointerId, moved:false };
});
document.addEventListener('pointermove', event => {
  if (letterHold?.pointerId === event.pointerId && Math.hypot(event.clientX - letterHold.clientX, event.clientY - letterHold.clientY) > 8) stopLetterHold();
  if (!drag || drag.pointer !== event.pointerId) return;
  drag.moved ||= Math.hypot(event.clientX-drag.startX,event.clientY-drag.startY)>8;
  if (!drag.moved) return;
  document.querySelector('.drop-slot.over')?.classList.remove('over');
  document.elementFromPoint(event.clientX,event.clientY)?.closest('[data-slot]')?.classList.add('over');
});
document.addEventListener('pointerup', event => {
  if (letterHold?.pointerId === event.pointerId) stopLetterHold();
  if (!drag || drag.pointer !== event.pointerId) return;
  const target = document.elementFromPoint(event.clientX,event.clientY)?.closest('[data-slot]');
  document.querySelector('.drop-slot.over')?.classList.remove('over');
  if (drag.moved) {
    ignoreClick=true;
    setTimeout(() => { ignoreClick=false; },0);
    const [test,q]=current();
    if (q && target) applySlot(test,q,target.dataset.slot,drag.value,drag.from);
  }
  drag=undefined;
});
document.addEventListener('pointercancel',() => { stopLetterHold(); drag=undefined; document.querySelector('.drop-slot.over')?.classList.remove('over'); });
document.addEventListener('contextmenu', event => { if (event.target.closest('.letter-keyboard')) event.preventDefault(); });
document.addEventListener('input',event => {
  if (!event.target.classList.contains('word-entry')) return;
  const [test,q] = current();
  write(test,q,event.target.value,false);
});

function mergeProgress(imported) {
  if (!imported || typeof imported !== 'object') return;
  for (const [id,test] of tests) {
    const restored=imported[id];
    if (!restored?.answers || typeof restored.answers !== 'object') continue;
    state[id] ??= {answers:{}};
    for (const q of test.questions) {
      const key=q.source.split('/').at(-1);
      const entry=restored.answers[key];
      if (entry && Number.isFinite(entry.at) && (state[id].answers[key]?.at || 0)<entry.at) state[id].answers[key]=entry;
    }
    if (!state[id].last && test.questions[restored.last-1]) state[id].last=restored.last;
  }
  persist();
}

function receiveCloudProgress(remote) {
  const [test, question] = current();
  const previous = question && readAnswer(test, question, state);
  const updated = mergeAnswers(state, remote);
  if (JSON.stringify(state) === JSON.stringify(updated)) return;
  state = updated;
  persist();
  if (!question) { render(); return; }
  const incoming = readAnswer(test, question, state);
  if (reviewOpen) { render(); return; }
  if (previous?.at !== incoming?.at || previous?.value !== incoming?.value) grade = incoming?.checked ? checkAnswer(question,incoming.value) : null;
  redrawAnswer(test, question, incoming?.value, !document.activeElement?.matches('.word-entry') && !drag);
}

async function receiveCloudTests(updates) {
  const applicable = updates.filter(({ test, previous }) => tests.get(test.id) === previous);
  if (!applicable.length) return;
  const verified = validatePack({ version: 1, tests: applicable.map(({ test }) => test) }).tests;
  await storeTests(verified);
  for (const { test, previous } of applicable) if (tests.get(test.id) === previous) tests.set(test.id, test);
  if (!current()[1]) render();
}

filePicker.addEventListener('change',async () => {
  const file = filePicker.files[0];
  filePicker.value = '';
  if (!file) return;
  try {
    if (file.size > 80*1024*1024) throw Error('Размер пакета превышает 80 МБ.');
    const pack = validatePack(JSON.parse((await file.text()).replace(/^\uFEFF/,'')));
    const now = Date.now();
    const imported = pack.tests.map((test, index) => {
      const previous = tests.get(test.id);
      return { ...test, addedAt: previous?.addedAt || (Number.isFinite(test.addedAt) ? test.addedAt : now - index), pendingCloud: cloudEnabled };
    });
    await storeTests(imported);
    for (const test of imported) tests.set(test.id,test);
    mergeProgress(pack.progress);
    const [page, subject] = route();
    if (page !== 'progress' && !(page === 'courses' && subject)) setUrl(`courses/${imported[0].subject}`);
    render();
    sync?.schedule();
    announce('Пакет заданий сохранён на устройстве.');
  } catch (error) { announce(error.message || 'Ошибка импорта.'); }
});

function showQuestionStart(force = false) {
  if (!force && !matchMedia('(max-width: 650px)').matches) return false;
  const question = view.querySelector('.question');
  if (!question) return false;
  question.focus({ preventScroll: true });
  question.scrollIntoView({ block: 'start', behavior: 'instant' });
  return true;
}

addEventListener('hashchange',() => {
  activeSlot=''; picked=''; grade=null;
  reviewOpen=false;
  keyboardMode='letters'; wordShift=true; heldLetter=undefined; stopLetterHold();
  if (matchMedia('(max-width:650px)').matches) drawerOpen=false;
  render();
  if (!showQuestionStart()) {
    window.scrollTo(0,0);
    view.focus({preventScroll:true});
  }
});
addEventListener('storage',event => {
  if (event.key===STORAGE && event.newValue) { try { receiveCloudProgress(JSON.parse(event.newValue)); } catch { /* leave current progress */ } }
});

const offline = document.querySelector('#offline');
let offlineReady = false;
let syncStatus = 'queued';
const onlineLabels = { synced: 'Сохранено в облаке', queued: 'Синхронизация', retry: 'Сохранено на устройстве' };
function showOffline(ready=false) {
  offlineReady = ready;
  offline.dataset.ready=String(ready);
  offline.lastElementChild.textContent = !navigator.onLine ? 'Офлайн' : cloudEnabled ? onlineLabels[syncStatus] || 'Синхронизация' : ready ? 'Офлайн готов' : 'Онлайн';
}
showOffline();
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').then(() => navigator.serviceWorker.ready).then(() => {
    showOffline(true);
    addEventListener('online',()=>showOffline(true));
  }).catch(()=>showOffline());
}
addEventListener('offline',()=>showOffline(offline.dataset.ready==='true'));
render();
try {
  for (const test of await savedTests()) tests.set(test.id, test);
  const starter = document.querySelector('meta[name="noo-starter-pack"]');
  if (starter && starter.dataset.tests.split(' ').some(id => !tests.has(id)) && navigator.onLine) {
    const response = await fetch(starter.content);
    if (!response.ok) throw Error('Не удалось загрузить пакет заданий.');
    const pack = validatePack(await response.json());
    const missing = pack.tests.filter(test => !tests.has(test.id));
    await storeTests(missing);
    for (const test of missing) if (!tests.has(test.id)) tests.set(test.id, test);
  }
} catch (error) { announce(error.message || 'Браузер не смог открыть хранилище тестов.'); }
render();
showQuestionStart();
if (cloudEnabled) sync = startSync({
  readState: () => state,
  listTests: () => new Map(tests),
  applyState: receiveCloudProgress,
  applyTests: receiveCloudTests,
  setStatus: status => { syncStatus = status; showOffline(offlineReady); },
});
