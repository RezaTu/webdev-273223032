// /sessions: the upcoming sessions of all my groups, with loading, empty, error and content states.
(function () {
  const { request, show, formatTime, el } = window.api;
  const $ = (selector) => document.querySelector(selector);

  function setState(state) {
    show($('#sessions-loading'), state === 'loading');
    show($('#sessions-empty'), state === 'empty');
    show($('#sessions-error'), state === 'error');
    show($('#sessions-list'), state === 'content');
  }

  async function load() {
    setState('loading');
    try {
      const { sessions } = await request('GET', '/api/sessions');
      if (sessions.length === 0) {
        setState('empty');
        return;
      }
      $('#sessions-list').replaceChildren(...sessions.map((session) => el('li', { class: 'item' },
        el('h3', { text: session.title }),
        el('p', { text: `${formatTime(session.starts_at)} · ${session.duration_minutes} min` }),
        el('p', { text: `Place: ${session.place}` }),
        el('p', {}, el('a', { href: `/groups/${session.group_id}`, text: session.group_name })),
      )));
      setState('content');
    } catch (error) {
      $('#sessions-error-message').textContent = error.message;
      setState('error');
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    $('#sessions-retry').addEventListener('click', load);
    load();
  });
})();
