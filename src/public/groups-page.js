// /groups: my groups, open groups to join, and the create-group form.
(function () {
  const { request, show, el, announce } = window.api;
  const $ = (selector) => document.querySelector(selector);

  function setState(state) {
    show($('#groups-loading'), state === 'loading');
    show($('#groups-error'), state === 'error');
    show($('#groups-content'), state === 'content');
  }

  function places(group) {
    return `${group.member_count} member${group.member_count === 1 ? '' : 's'} · ${group.remaining_spots} place${group.remaining_spots === 1 ? '' : 's'} left`;
  }

  function groupItem(group, action) {
    return el('li', { class: 'item' },
      el('span', { class: 'badge', text: group.course_code }),
      el('h3', {}, el('a', { href: `/groups/${group.id}`, text: group.title })),
      group.description ? el('p', { text: group.description }) : null,
      el('p', { text: places(group) }),
      action,
    );
  }

  async function join(group, button) {
    button.disabled = true;
    button.textContent = 'Joining…';
    try {
      await request('POST', `/api/groups/${group.id}/membership`);
      announce($('#groups-announcement'), `You joined ${group.title}.`);
      await load();
    } catch (error) {
      button.disabled = false;
      button.textContent = 'Join group';
      announce($('#groups-announcement'), error.message);
    }
  }

  async function load() {
    setState('loading');
    try {
      const { mine, open } = await request('GET', '/api/groups');
      show($('#mine-empty'), mine.length === 0);
      $('#mine-list').replaceChildren(...mine.map((group) => groupItem(group,
        group.is_owner ? el('span', { class: 'badge', text: 'You own this group' }) : null)));
      show($('#open-empty'), open.length === 0);
      $('#open-list').replaceChildren(...open.map((group) => {
        const button = el('button', { type: 'button', text: 'Join group' });
        button.addEventListener('click', () => join(group, button));
        return groupItem(group, el('div', { class: 'actions' }, button));
      }));
      setState('content');
    } catch (error) {
      $('#groups-error-message').textContent = error.message;
      setState('error');
    }
  }

  async function create(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button[type="submit"]');
    const errorBox = $('#create-error');
    errorBox.hidden = true;
    button.disabled = true;
    try {
      const data = Object.fromEntries(new FormData(form));
      data.capacity = Number(data.capacity);
      const group = await request('POST', '/api/groups', data);
      form.reset();
      announce($('#groups-announcement'), `Created ${group.title}. You are its owner.`);
      await load();
    } catch (error) {
      errorBox.textContent = error.message;
      errorBox.hidden = false;
    } finally {
      button.disabled = false;
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    $('#groups-retry').addEventListener('click', load);
    $('#create-group-form').addEventListener('submit', create);
    load();
  });
})();
