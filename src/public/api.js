// The one place the browser talks to the REST API. Every page script calls api.request.
(function () {
  const OFFLINE = 'The server could not be reached. Check your connection and try again.';

  async function request(method, path, body) {
    let response;
    try {
      response = await fetch(path, {
        method,
        headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: 'same-origin',
      });
    } catch {
      throw new Error(OFFLINE);
    }
    if (response.status === 401) {
      window.location.assign('/login');
      throw new Error('Your session has ended. Please sign in again.');
    }
    if (response.status === 204) return null;
    let data = null;
    try {
      data = await response.json();
    } catch {
      // A proxy error page or an empty body: fall through to a readable message.
    }
    if (!response.ok) {
      const error = new Error(data?.error || `The server answered ${response.status}. Please try again.`);
      error.status = response.status;
      throw error;
    }
    return data;
  }

  function show(element, visible) {
    element.hidden = !visible;
  }

  function formatTime(iso) {
    return new Date(iso).toLocaleString(undefined, {
      weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
    });
  }

  // Builds an element with text content only, so data from the server is never parsed as HTML.
  function el(tag, attributes = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attributes)) {
      if (key === 'text') node.textContent = value;
      else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value);
    }
    for (const child of children) if (child) node.append(child);
    return node;
  }

  function announce(element, message) {
    element.textContent = message;
    element.hidden = false;
    clearTimeout(element._timer);
    element._timer = setTimeout(() => { element.hidden = true; }, 6000);
  }

  async function showUser() {
    const who = document.querySelector('#who');
    if (!who) return;
    try {
      const me = await request('GET', '/api/me');
      who.textContent = me.email;
    } catch {
      who.textContent = '';
    }
  }

  window.api = { request, show, formatTime, el, announce };
  document.addEventListener('DOMContentLoaded', showUser);
})();
