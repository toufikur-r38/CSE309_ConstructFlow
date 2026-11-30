/* How the browser talks to the server: one fetch wrapper, plus the client store.
   The client store looks like core/store.js to the pages. Its read methods work on the records
   fetched from GET /api/records; its write methods send the request listed in core/routes.js. */
(function () {
  'use strict';

  const {routes, buildRequest} = ConstructFlowRoutes;
  const OFFLINE = "Can't reach ConstructFlow. Check your internet connection and try again.";

  // here(): the current address, so the error and sign-in pages can bring the user back to it.
  const here = () => encodeURIComponent(location.pathname + location.search + location.hash);

  /* request(): calls the server with the session cookie and returns the JSON answer.
     Errors are thrown with the server's message and a status; error.network means no answer came back.
     A 401 means the session ended: the error page explains it and offers Sign in. */
  async function request(method, path, body) {
    const options = {method, credentials: 'same-origin', headers: {accept: 'application/json'}};
    if (method !== 'GET') {
      options.headers['content-type'] = 'application/json';
      options.body = JSON.stringify(body ?? {});
    }
    let response;
    try {
      response = await fetch(path, options);
    } catch (_) {
      throw Object.assign(new Error(OFFLINE), {network: true});
    }
    if (response.status === 401 && path !== '/api/auth/me') {
      location.href = '/error.html?code=401&from=' + here();
      return new Promise(() => {}); // Never settles: the page is being left.
    }
    let data;
    try {
      data = await response.json();
    } catch (_) {
      // Not JSON: the connection dropped halfway, or the host answered instead of ConstructFlow.
      if (response.ok) throw Object.assign(new Error(OFFLINE), {network: true});
      data = {};
    }
    if (!response.ok) {
      throw Object.assign(new Error(data.error || 'Something went wrong on our side. Try again in a minute.'), {status: response.status});
    }
    return data;
  }

  // loadRecords(): everything this user may see, already filtered by the server.
  async function loadRecords() {
    const {records} = await request('GET', '/api/records');
    if (!records) throw Object.assign(new Error('The server sent no records.'), {status: 500});
    return records;
  }

  /* clientStore(): the store the pages use. After a successful write its "changed" flag is true,
     which tells app.js to fetch the records again before drawing the page. */
  function clientStore(records, user) {
    const store = {...ConstructFlow.createReader(records, user.role), changed: false};
    for (const name of Object.keys(routes)) {
      store[name] = async (...args) => {
        const {method, url, body} = buildRequest(name, args);
        const {result} = await request(method, url, body);
        store.changed = true;
        return result;
      };
    }
    return store;
  }

  CF.api = {request, loadRecords, clientStore, here};
})();
