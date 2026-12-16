// /groups/:id: details, membership, the group's sessions, and the owner's tools.
(function () {
  const { request, show, formatTime, el, announce } = window.api;
  const $ = (selector) => document.querySelector(selector);
  const groupId = document.body.dataset.groupId;
  let group = null;
  let me = null;

  function setState(state) {
    show($('#group-loading'), state === 'loading');
    show($('#group-error'), state === 'error');
    show($('#group-content'), state === 'content');
  }

  function fail(box, error) {
    box.textContent = error.message;
    box.hidden = false;
  }

  async function busy(button, label, work) {
    const original = button.textContent;
    button.disabled = true;
    button.textContent = label;
    try {
      return await work();
    } finally {
      button.disabled = false;
      button.textContent = original;
    }
  }

  async function load() {
    setState('loading');
    try {
      [group, me] = await Promise.all([
        request('GET', `/api/groups/${groupId}`),
        request('GET', '/api/me'),
      ]);
      render();
      setState('content');
      if (group.isMember) await loadSessions();
    } catch (error) {
      $('#group-error-message').textContent = error.status === 404
        ? 'There is no study group with this address.'
        : error.message;
      setState('error');
    }
  }

  function render() {
    document.title = `${group.title} | Study Groups`;
    $('#group-course').textContent = group.course_code;
    $('#group-title').textContent = group.title;
    $('#group-description').textContent = group.description || 'No description yet.';
    $('#group-places').textContent = `${group.capacity} places in total`;
    $('#membership-error').hidden = true;
    show($('#membership-empty'), !group.isMember);
    show($('#membership-active'), group.isMember);
    show($('#leave-button'), group.isMember && !group.isOwner);
    $('#membership-badge').textContent = group.isOwner ? 'You own this group' : 'Member';
    show($('#sessions-card'), group.isMember);
    show($('#members-card'), group.isMember);
    show($('#owner-card'), group.isOwner);
    if (group.isOwner) {
      $('#suggestion-course').value ||= group.course_code;
      $('#suggestion-topic').value ||= group.description;
      $('#edit-title').value = group.title;
    }
    $('#members-list').replaceChildren(...group.members.map((member) => {
      const actions = el('div', { class: 'actions' });
      if (group.isOwner && !member.is_owner) {
        const remove = el('button', { type: 'button', class: 'button-danger', text: `Remove ${member.email}` });
        remove.addEventListener('click', () => removeMember(member, remove));
        actions.append(remove);
      }
      return el('li', { class: 'item' },
        el('h3', { text: member.email ?? (member.is_owner ? 'Group owner' : 'Another member') }),
        member.is_owner ? el('span', { class: 'badge', text: 'Owner' }) : null,
        actions);
    }));
    if (group.isMember) loadMembership();
  }

  async function loadMembership() {
    try {
      const status = await request('GET', `/api/groups/${groupId}/membership`);
      $('#muted').value = String(status.muted);
    } catch (error) {
      fail($('#membership-error'), error);
    }
  }

  async function loadSessions() {
    show($('#group-sessions-loading'), true);
    show($('#group-sessions-empty'), false);
    show($('#group-sessions-error'), false);
    try {
      const { sessions } = await request('GET', `/api/groups/${groupId}/sessions`);
      show($('#group-sessions-empty'), sessions.length === 0);
      $('#group-sessions-list').replaceChildren(...sessions.map(sessionItem));
    } catch (error) {
      fail($('#group-sessions-error'), error);
    } finally {
      show($('#group-sessions-loading'), false);
    }
  }

  function sessionItem(session) {
    const item = el('li', { class: 'item' },
      el('h3', { text: session.title }),
      el('p', { text: `${formatTime(session.starts_at)} · ${session.duration_minutes} min · ${session.place}` }));
    if (session.created_by === me.id) {
      const cancel = el('button', { type: 'button', class: 'button-danger', text: 'Cancel session' });
      cancel.addEventListener('click', () => busy(cancel, 'Cancelling…', async () => {
        try {
          await request('DELETE', `/api/sessions/${session.id}`);
          announce($('#announcement'), `Cancelled "${session.title}".`);
          await loadSessions();
        } catch (error) {
          announce($('#announcement'), error.message);
        }
      }));
      item.append(el('div', { class: 'actions' }, cancel));
    }
    return item;
  }

  async function join() {
    await busy($('#join-button'), 'Joining…', async () => {
      try {
        await request('POST', `/api/groups/${groupId}/membership`);
        announce($('#announcement'), 'You joined the group.');
        await load();
      } catch (error) {
        fail($('#membership-error'), error);
      }
    });
  }

  async function leave() {
    await busy($('#leave-button'), 'Leaving…', async () => {
      try {
        await request('DELETE', `/api/groups/${groupId}/membership`);
        announce($('#announcement'), 'You left the group.');
        await load();
      } catch (error) {
        fail($('#membership-error'), error);
      }
    });
  }

  async function savePreference(event) {
    event.preventDefault();
    try {
      const { muted } = await request('PATCH', `/api/groups/${groupId}/membership/preferences`, {
        muted: Number($('#muted').value),
      });
      announce($('#announcement'), muted === 1 ? 'Notifications muted.' : 'Notifications are on.');
    } catch (error) {
      fail($('#membership-error'), error);
    }
  }

  async function removeMember(member, button) {
    await busy(button, 'Removing…', async () => {
      try {
        await request('DELETE', `/api/groups/${groupId}/members/${member.id}`);
        announce($('#announcement'), `Removed ${member.email}.`);
        await load();
      } catch (error) {
        announce($('#announcement'), error.message);
      }
    });
  }

  async function suggest(event) {
    event.preventDefault();
    const status = $('#study-plan-status');
    const message = $('#study-plan-message');
    message.hidden = true;
    status.textContent = 'Asking the model for an agenda… this can take a few seconds.';
    status.hidden = false;
    await busy($('#suggest-button'), 'Thinking…', async () => {
      try {
        const result = await request('POST', `/api/groups/${groupId}/study-plan-suggestion`, {
          courseName: $('#suggestion-course').value,
          topic: $('#suggestion-topic').value,
          durationMinutes: Number($('#suggestion-duration').value),
        });
        if (result.suggestion) {
          $('#session-title').value = result.suggestion.title;
          $('#session-topics').value = result.suggestion.topics.map((t, i) => `${i + 1}. ${t}`).join('\n');
          $('#session-duration').value = $('#suggestion-duration').value;
          $('#suggestion-badge').hidden = false;
          $('#session-title').focus();
        } else {
          fail(message, new Error(result.message));
        }
      } catch {
        fail(message, new Error('AI suggestion unavailable—enter session details manually'));
      } finally {
        status.hidden = true;
      }
    });
  }

  async function schedule(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const errorBox = $('#session-error');
    errorBox.hidden = true;
    const startsAt = new Date($('#session-starts').value);
    await busy(form.querySelector('button[type="submit"]'), 'Saving…', async () => {
      try {
        const session = await request('POST', `/api/groups/${groupId}/sessions`, {
          title: $('#session-title').value,
          startsAt: Number.isNaN(startsAt.getTime()) ? '' : startsAt.toISOString(),
          durationMinutes: Number($('#session-duration').value),
          place: $('#session-place').value,
        });
        form.reset();
        $('#suggestion-badge').hidden = true;
        announce($('#announcement'), `Scheduled "${session.title}".`);
        await loadSessions();
      } catch (error) {
        fail(errorBox, error);
      }
    });
  }

  async function rename(event) {
    event.preventDefault();
    const errorBox = $('#edit-error');
    errorBox.hidden = true;
    try {
      const { title } = await request('PATCH', `/api/groups/${groupId}`, { title: $('#edit-title').value });
      group.title = title;
      $('#group-title').textContent = title;
      document.title = `${title} | Study Groups`;
      announce($('#announcement'), 'Group renamed.');
    } catch (error) {
      fail(errorBox, error);
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    $('#group-retry').addEventListener('click', load);
    $('#join-button').addEventListener('click', join);
    $('#leave-button').addEventListener('click', leave);
    $('#muted-preference-form').addEventListener('submit', savePreference);
    $('#study-plan-form').addEventListener('submit', suggest);
    $('#session-form').addEventListener('submit', schedule);
    $('#edit-group-form').addEventListener('submit', rename);
    load();
  });
})();
