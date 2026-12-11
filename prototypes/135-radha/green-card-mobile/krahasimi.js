'use strict';

const input = Object.fromEntries(['screen', 'theme', 'locale', 'viewport', 'palette']
  .map(key => [key, document.getElementById(key)]));
const controls = document.getElementById('controls');
const panels = document.getElementById('panels');
const roleEntry = document.getElementById('role-entry-list');
const feedback = document.getElementById('feedback');
const exercise = document.getElementById('exercise');
const exerciseView = document.getElementById('exercise-view');
const exerciseFeedback = document.getElementById('exercise-feedback');
const parameters = new URLSearchParams(location.search);
const opened = parameters.get('hapu');
const directPalette = parameters.get('direct');
const isExercise = Object.hasOwn(palettes, opened);
const isDirect = Object.hasOwn(palettes, directPalette);
const compactGallery = matchMedia('(max-width: 670px), (hover: none) and (pointer: coarse)');
const remember = new Map();
let sequence = 0;
let preparations = Promise.resolve();
let framesBlocked = false;

const previewSizes = { phone: [390, 844], desktop: [1440, 1000] };
const resize = new ResizeObserver(entries => {
  for (const { target, contentRect } of entries) {
    target.style.setProperty('--preview-scale', contentRect.width / Number(target.dataset.width));
  }
});

function stateURL(state, palette, mode = 'hapu') {
  const params = new URLSearchParams({ ...state, simulim: '1' });
  if (palette) params.set(mode, palette);
  return './?' + params;
}

function currentState() {
  return Object.fromEntries(Object.entries(input).map(([key, element]) => [key, element.value]));
}

function fullScreenURL(palette, state, token) {
  const target = new URL(screenURL(palette, state.screen, state.locale, state.theme, token));
  if (state.screen === 'home') target.hash = 'turn';
  return target.href;
}

function renderRoleLinks(state) {
  const roles = [
    ['home', 'Anëtari · Radha juaj'],
    ['queue', 'Stafi · Radha ime'],
    ['agent', 'Agjenti'],
    ['manager', 'Menaxheri i degës (pas pilotit, demonstrim)'],
    ['admin', 'Administratori'],
    ['cash', 'Arka'],
  ];
  roleEntry.replaceChildren(...roles.map(([screen, label]) => {
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.href = stateURL({ ...state, screen }, state.palette, 'direct');
    link.dataset.roleScreen = screen;
    link.textContent = label;
    item.append(link);
    return item;
  }));
}

function createFrame(palette, state, token, presentationOnly) {
  const frame = document.createElement('iframe');
  frame.title = palettes[palette].name + ' · ' + screens[state.screen][0];
  frame.dataset.theme = state.theme;
  // The embedded document resolves prefers-color-scheme from the frame.
  frame.inert = presentationOnly;
  if (presentationOnly) frame.setAttribute('tabindex', '-1');
  const destination = {
    cash: '[data-sales-receipt]',
    difference: '[data-sales-receipt]',
    cashResolved: '[data-cash-step="reconciliation"]',
    closeDifference: '#sales-current-close',
    green: '#gc-external-register',
    greenRecipients: '#gc-external-register',
    greenRevoked: '#gc-external-register',
    greenHistory: '#gc-authority',
  }[state.screen];
  if (destination) frame.addEventListener('load', () => {
    if (state.screen === 'greenHistory') frame.contentDocument?.querySelector('[data-gc-authority-history]')?.setAttribute('open', '');
    frame.contentDocument?.querySelector(destination)?.scrollIntoView({ block: 'start' });
  }, { once: true });
  frame.src = screenURL(palette, state.screen, state.locale, state.theme, token);
  return frame;
}

function panel(palette, state, token, embedded) {
  const info = palettes[palette];
  const card = document.createElement('article');
  card.className = 'panel';
  card.dataset.palette = palette;
  const header = document.createElement('header');
  header.className = 'panel-top';
  const heading = document.createElement('div');
  const h = document.createElement('h2');
  const swatches = document.createElement('span');
  swatches.className = 'swatches';
  swatches.setAttribute('aria-hidden', 'true');
  for (const color of info.colors) {
    const dot = document.createElement('i');
    dot.style.backgroundColor = color;
    swatches.append(dot);
  }
  h.append(swatches, info.name);
  const desc = document.createElement('p');
  desc.textContent = info.detail;
  heading.append(h, desc);
  const open = document.createElement('a');
  open.className = 'open';
  open.textContent = 'Hap për provë';
  open.setAttribute('aria-label', 'Hap për provë · ' + info.name);
  open.href = stateURL(state, palette, embedded ? 'hapu' : 'direct');
  header.append(heading, open);
  card.append(header);
  if (!embedded) return card;

  const device = document.createElement('div');
  device.className = 'device';
  const [width, height] = previewSizes[state.viewport];
  device.dataset.width = width;
  device.style.setProperty('--preview-width', width);
  device.style.setProperty('--preview-height', height);
  device.append(createFrame(palette, state, token, true));
  card.append(device);
  resize.observe(device);
  return card;
}

async function tokenFor(screen, reset) {
  if (reset || !remember.has(screen)) {
    remember.clear();
    const prepare = preparations.then(() => {
      if (reset) {
        for (const storage of [localStorage, sessionStorage]) {
          for (const key of Object.keys(storage)) {
            if (key.startsWith('radha-')) storage.removeItem(key);
          }
        }
      }
      return prepareScreen(screen);
    });
    remember.set(screen, prepare);
    preparations = prepare.catch(() => {});
  }
  try {
    return await remember.get(screen);
  } catch (error) {
    remember.delete(screen);
    throw error;
  }
}

async function render(reset = false) {
  const revision = ++sequence;
  const state = currentState();
  const notice = isExercise ? exerciseFeedback : feedback;
  const target = isExercise ? exerciseView : panels;
  notice.textContent = 'Po hapet skenari…';
  target.setAttribute('aria-busy', 'true');
  // The inherited cash store limits transactions to its isolated rehearsal query.
  history.replaceState(null, '', stateURL(state, isExercise ? opened : ''));
  if (!isExercise) renderRoleLinks(state);
  try {
    if (!isExercise && (compactGallery.matches || framesBlocked)) {
      renderPanels(state, null, false);
      notice.textContent = '';
      return;
    }
    const token = await tokenFor(state.screen, reset);
    if (revision !== sequence) return;
    if (isExercise) {
      const palette = screenPalette(state.screen, opened);
      exerciseView.replaceChildren(createFrame(palette, state, token, false));
      document.getElementById('back').href = stateURL(state);
      const fullScreen = document.getElementById('exercise-open');
      fullScreen.href = fullScreenURL(palette, state, token);
      fullScreen.hidden = false;
      document.getElementById('exercise-title').textContent = palettes[palette].name + ' · ' + screens[state.screen][0];
    } else {
      renderPanels(state, token, true);
    }
    notice.textContent = state.screen === 'invite' && state.locale !== 'sq'
      ? 'Emaili shembull paraqitet në gjuhën e anëtarit të provës, shqip.' : '';
    target.setAttribute('aria-busy', 'false');
  } catch (error) {
    if (revision !== sequence) return;
    target.replaceChildren();
    notice.textContent = 'Skenari sintetik nuk u hap. Ringarko faqen për ta provuar përsëri.';
    console.error(error);
    target.setAttribute('aria-busy', 'false');
  }
}

function renderPanels(state, token, embedded) {
  resize.disconnect();
  panels.dataset.view = state.viewport;
  const baseline = input.palette.querySelector('option[value="baza"]');
  baseline.disabled = state.screen === 'greenRecipients';
  const preview = screenPalette(state.screen, state.palette);
  if (preview !== state.palette) input.palette.value = preview;
  const choices = state.viewport === 'desktop' ? [preview] : Object.keys(palettes).filter(palette => palette !== 'baza' || !baseline.disabled);
  panels.replaceChildren(...choices.map(palette => panel(palette, state, token, embedded)));
  document.getElementById('palette-control').hidden = state.viewport !== 'desktop';
  panels.setAttribute('aria-busy', 'false');
}

async function launchDirect() {
  document.querySelector('.topline').hidden = true;
  document.querySelector('.gallery').hidden = true;
  document.getElementById('direct-launch').hidden = false;
  const state = currentState();
  try {
    const token = await prepareScreen(state.screen);
    location.replace(fullScreenURL(directPalette, state, token));
  } catch (error) {
    document.getElementById('direct-status').textContent =
      'Skenari sintetik nuk u hap. Ringarko faqen për ta provuar përsëri.';
    const back = document.getElementById('direct-back');
    back.href = stateURL(state);
    back.hidden = false;
    console.error(error);
  }
}

for (const [key, screen] of Object.entries(screens)) input.screen.add(new Option(screen[0], key));
for (const [key, palette] of Object.entries(palettes)) input.palette.add(new Option(palette.name, key));
input.palette.value = 'kobalt';

for (const [key, element] of Object.entries(input)) {
  const remembered = parameters.get(key);
  if ([...element.options].some(option => option.value === remembered)) element.value = remembered;
}
if (!parameters.has('screen')) input.screen.value = 'home';

if (isDirect) {
  launchDirect();
} else if (isExercise) {
  document.querySelector('.topline').hidden = true;
  document.querySelector('.gallery').hidden = true;
  exercise.hidden = false;
  document.getElementById('restart').addEventListener('click', () => render(true));
  render();
} else {
  controls.addEventListener('submit', event => event.preventDefault());
  controls.addEventListener('change', () => render());
  compactGallery.addEventListener('change', () => render());
  document.addEventListener('securitypolicyviolation', event => {
    if (event.effectiveDirective !== 'frame-src' || framesBlocked) return;
    framesBlocked = true;
    render();
  });
  render();
}
