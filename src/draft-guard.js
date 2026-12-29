// Track history positions, never draft data. Older browsers lack Navigation.currentEntry.
let fallbackPosition = history.state?.position ?? 0;
if (!window.navigation?.currentEntry) {
  history.replaceState({ ...history.state, position: fallbackPosition }, '');
  window.addEventListener('popstate', event => {
    // A manually entered fragment creates a new entry without application state.
    fallbackPosition = event.state?.position ?? fallbackPosition + 1;
    if (event.state?.position == null) history.replaceState({ ...event.state, position: fallbackPosition }, '');
  });
}

function position() {
  return window.navigation?.currentEntry?.index ?? fallbackPosition;
}

export function pushPage(state, url = location.href) {
  if (window.navigation?.currentEntry) history.pushState(state, '', url);
  else history.pushState({ ...state, position: ++fallbackPosition }, '', url);
}

export function setupDraftGuard(form, dialog) {
  let initial = null;
  let editorPosition;
  let pendingTraversal = 0;
  let onDiscard;

  function snapshot() {
    // Keep incomplete fields and repeated service names. The search query is not saved.
    const data = new FormData(form);
    data.delete('wikiQuery');
    return JSON.stringify([...data]);
  }

  function changed() {
    return initial !== null && initial !== snapshot();
  }

  function warn(event) {
    event.preventDefault();
    event.returnValue = true;
  }

  function updateWarning() {
    if (changed()) window.addEventListener('beforeunload', warn);
    else window.removeEventListener('beforeunload', warn);
  }

  form.addEventListener('input', updateWarning);
  form.addEventListener('change', updateWarning);

  function begin() {
    initial = snapshot();
    editorPosition = position();
  }

  function end() {
    initial = null;
    pendingTraversal = 0;
    onDiscard = null;
    window.removeEventListener('beforeunload', warn);
  }

  // A queued close event can belong to a previous opening of the dialog.
  dialog.addEventListener('submit', event => {
    event.preventDefault();
    const leave = onDiscard;
    onDiscard = null;
    dialog.close();
    if (event.submitter?.value !== 'discard' || !leave) return;
    end();
    leave();
  });
  dialog.addEventListener('cancel', () => { onDiscard = null; });

  function confirmExit(leave) {
    if (dialog.open) return;
    onDiscard = leave;
    dialog.showModal();
  }

  function handleTraversal() {
    if (!changed()) return false;
    // hashchange runs after traversal. Return to the editor without rendering
    // either route, then replay the original jump only on explicit discard.
    const delta = position() - editorPosition;
    if (delta) {
      pendingTraversal = delta;
      history.go(-delta);
    } else if (pendingTraversal) {
      const jump = pendingTraversal;
      pendingTraversal = 0;
      confirmExit(() => history.go(jump));
    }
    return true;
  }

  return { begin, end, changed, confirmExit, handleTraversal };
}
