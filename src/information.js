import { language, t } from './i18n/index.js';

const icons = [
  '<circle cx="12" cy="12" r="9.5"/><path d="m16.5 7.5-2.7 6.3-6.3 2.7 2.7-6.3z"/>',
  '<path d="M3 4v16M7 4v16m4-13v13m3-16 6 16"/>',
  '<path d="M3 6l2 2 4-5M3 14l2 2 4-5M13 6h8m-8 8h8M3 21h18"/>',
  '<rect x="2" y="4" width="20" height="14" rx="2.5"/><path d="M8 21h8M10 8l5 3-5 3z"/>',
  '<ellipse cx="12" cy="5.5" rx="8.5" ry="3.5"/><path d="M3.5 5.5v13c0 4.7 17 4.7 17 0v-13M3.5 12c0 4.7 17 4.7 17 0"/>',
  '<path d="M3 6h3m5 0h10M3 18h10m5 0h3"/><circle cx="8.5" cy="6" r="2.5"/><circle cx="15.5" cy="18" r="2.5"/>',
];

export function setupInformation(pushPage = state => history.pushState(state, '')) {
  const dialog = document.getElementById('info-dialog');
  const source = document.getElementById('info-source').content;
  const heading = document.getElementById('info-heading');
  const back = document.getElementById('info-back');
  const close = document.getElementById('info-close');
  const content = document.getElementById('info-content');
  const nav = document.getElementById('help-topics');
  const list = nav.querySelector('div');
  const mobile = matchMedia('(max-width: 750px)');
  const links = [...document.querySelectorAll('a[aria-haspopup="dialog"]')];
  const positions = new Map();
  // History entries can outlive an update of the application.
  const previousPages = { ayuda: 'help', acerca: 'about', privacidad: 'privacy' };
  function currentPage() {
    const state = history.state?.information;
    return state && Object.hasOwn(previousPages, state.page) ? { ...state, page: previousPages[state.page] } : state;
  }

  let selected = 0;
  let opener;
  let openerTop;
  let pending = false;
  let aboutScroll = 0;

  // Anchor the reading position to a question, since translations have different heights.
  function remember() {
    if (content.hidden || !content.querySelector('.help-topic')) return;
    const top = content.scrollTop + content.querySelector('h3').offsetHeight;
    const questions = [...content.querySelectorAll('details')];
    const anchor = questions.findLast(row => row.offsetTop <= top + 1) ?? questions[0];
    positions.set(selected, {
      open: questions.findIndex(row => row.open),
      index: questions.indexOf(anchor),
      fraction: (top - anchor.offsetTop) / anchor.offsetHeight,
    });
  }

  function showTopic(topic) {
    content.replaceChildren(topic.cloneNode(true));
    content.querySelector('h3').setAttribute('aria-live', 'polite');
    const rows = content.querySelectorAll('details');
    const saved = positions.get(selected);
    if (saved?.open >= 0) rows[saved.open].open = true;
    const row = rows[saved?.index ?? 0];
    content.scrollTop = row.offsetTop + (saved?.fraction ?? 0) * row.offsetHeight
      - content.querySelector('h3').offsetHeight;
  }

  function showTopics(topics) {
    const count = topics.reduce((sum, topic) => sum + topic.querySelectorAll('details').length, 0);
    nav.querySelector('p').textContent = t('helpTopics') + ' · ' + t('helpQuestions', count);
    list.replaceChildren(...topics.map((topic, i) => {
      const button = document.createElement('button');
      button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${icons[i]}</svg><span></span>`;
      const label = button.querySelector('span');
      label.textContent = topic.querySelector('h3').textContent;
      const total = document.createElement('small');
      total.textContent = t('helpQuestions', topic.querySelectorAll('details').length);
      label.append(total);
      if (!mobile.matches && i === selected) button.setAttribute('aria-current', 'true');
      button.onclick = () => {
        remember();
        selected = i;
        if (mobile.matches) {
          openPage({ page: 'help', topic: i, anchor: opener.hash });
        } else {
          list.querySelector('[aria-current]')?.removeAttribute('aria-current');
          button.setAttribute('aria-current', 'true');
          showTopic(topic);
        }
      };
      return button;
    }));
  }

  function render({ page, topic, branding = false }) {
    const help = page === 'help';
    const index = help && mobile.matches && topic == null;
    const drillDown = help && mobile.matches && !index;
    dialog.classList.toggle('show-help', help);
    const title = help ? (drillDown ? 'help' : 'helpTitle') : page;
    heading.textContent = t(branding ? 'branding' : title);
    back.hidden = !drillDown && !branding;
    back.dataset.i18nAriaLabel = branding ? 'backAbout' : 'backTopics';
    back.setAttribute('aria-label', t(back.dataset.i18nAriaLabel));
    nav.hidden = !help || drillDown;
    content.hidden = index;
    if (!help) {
      const section = source.getElementById(branding ? 'branding' : page).querySelector('[lang="' + language + '"]');
      content.replaceChildren(section.cloneNode(true));
      content.scrollTop = 0;
      // External resources must not unload an unsaved editor.
      for (const link of content.querySelectorAll('a:not([data-branding])')) {
        link.target = '_blank';
        link.relList.add('noopener');
      }
    } else {
      const topics = [...source.querySelectorAll('div[lang="' + language + '"] > .help-topic')];
      if (!nav.hidden) showTopics(topics);
      if (index) content.replaceChildren();
      else showTopic(topics[selected]);
    }
  }

  function sync() {
    pending = false;
    const state = currentPage();
    if (!state) {
      if (!dialog.open) return;
      dialog.close();
      aboutScroll = 0;
      positions.clear();
      content.replaceChildren();
      nav.scrollTop = 0;
      selected = 0;
      // Browsers can move focus and scroll to the fragment after popstate.
      if (location.hash && history.scrollRestoration === 'auto') {
        requestAnimationFrame(() => {
          if (dialog.open) return;
          window.scrollBy(0, opener.getBoundingClientRect().top - openerTop);
          opener.focus({ preventScroll: true });
        });
      } else opener.focus({ preventScroll: true });
      return;
    }
    const entering = !dialog.open;
    const returningToAbout = state.page === 'about' && !state.branding && content.querySelector('.branding');
    if (entering) {
      opener = links.find(link => link.hash === (state.anchor || '#' + state.page));
      if (!opener) return;
      openerTop = opener.getBoundingClientRect().top;
      dialog.showModal();
    } else remember();
    if (state.topic != null) selected = state.topic;
    render(state);
    if (entering && state.direct) {
      const question = opener.hash.slice('#help-'.length);
      const row = content.querySelector('[data-question="' + question + '"]');
      if (row) {
        row.open = true;
        alignQuestion(row);
      }
    }
    if (entering && opener.hash === '#licenses' && !state.branding) {
      content.scrollTop = content.querySelector('[data-licenses]').offsetTop - 16;
    }
    if (returningToAbout) {
      content.scrollTop = aboutScroll;
      const link = content.querySelector('[data-branding]');
      link.focus({ preventScroll: true });
      link.scrollIntoView({ block: 'nearest' });
    } else if (!entering) {
      if (!back.hidden) back.focus({ preventScroll: true });
      else list.children[selected]?.focus();
    }
  }

  // Keep the URL unchanged. A hash change would re-render and reset the editor.
  function openPage(information) {
    pushPage({ ...history.state, information });
    sync();
  }

  function leave(all) {
    if (pending) return;
    pending = true;
    const { branding, topic, direct, anchor } = history.state.information;
    // A direct topic link has no previous topic list in the browser history.
    if (direct && !all) {
      history.replaceState({ ...history.state, information: { page: 'help', anchor } }, '');
      sync();
      return;
    }
    history.go(all && (branding || (topic != null && !direct)) ? -2 : -1);
  }

  for (const link of links) link.addEventListener('click', event => {
    if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const anchor = link.hash;
    const topic = /^#help-(\d+)(?:\.\d+)?$/.exec(anchor);
    event.preventDefault();
    if (topic) openPage({ page: 'help', anchor, topic: Number(topic[1]) - 1, direct: true });
    else openPage({ page: anchor === '#licenses' ? 'about' : anchor.slice(1), anchor });
  });
  back.onclick = () => leave(false);
  close.onclick = () => leave(true);
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    leave(!mobile.matches && !history.state.information.branding);
  });
  content.addEventListener('click', event => {
    if (event.target.closest('[data-branding]')) {
      if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      aboutScroll = content.scrollTop;
      openPage({ page: 'about', branding: true, anchor: opener.hash });
      return;
    }
    const row = event.target.closest('summary')?.parentElement;
    if (!row || row.open) return;
    requestAnimationFrame(() => {
      if (!row.isConnected || !row.open) return;
      alignQuestion(row);
    });
  });

  function alignQuestion(row) {
    const top = row.offsetTop - content.querySelector('h3').offsetHeight;
    if (top < content.scrollTop || row.offsetTop + row.offsetHeight > content.scrollTop + content.clientHeight) {
      content.scrollTop = top;
    }
  }

  window.addEventListener('popstate', sync);
  mobile.addEventListener('change', () => {
    if (!dialog.open) return;
    remember();
    render(currentPage());
    close.focus({ preventScroll: true });
  });
  sync();
  return {
    refresh() {
      if (!dialog.open) return;
      const focused = document.activeElement;
      const question = focused.closest('details')?.dataset.question;
      const index = [...list.children].indexOf(focused);
      remember();
      render(currentPage());
      if (question) content.querySelector(`[data-question="${question}"] summary`)?.focus({ preventScroll: true });
      if (index >= 0) list.children[index]?.focus({ preventScroll: true });
    },
  };
}
