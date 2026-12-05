/* Application shell: header, page rendering, and the shared form/button listeners.
   Each module registers its own pages, tabs, form handlers, and actions on CF. */
document.addEventListener('DOMContentLoaded', () => {
  'use strict';

  const {C, page, user, root, store, STOP, url, notify, navigate, escape, button, problem, icon, params, api} = CF.ui;
  // Pages each role sees in the menu. This only hides links; the server enforces access.
  const navAllowed = {
    administrator: ['dashboard', 'team', 'activity', 'settings'],
    md: ['dashboard', 'projects', 'sales', 'collections', 'customers', 'approvals', 'reports', 'procurement', 'expenses', 'buyer', 'team', 'activity'],
    pm: ['dashboard', 'projects', 'procurement', 'reports'],
    sales: ['dashboard', 'projects', 'sales', 'collections', 'customers', 'reports', 'buyer'],
    accounts: ['dashboard', 'projects', 'collections', 'expenses', 'procurement', 'reports'],
    viewer: ['dashboard', 'projects', 'sales', 'collections', 'customers', 'approvals', 'reports', 'procurement', 'expenses', 'buyer']
  };
  // Actions that ask "Are you sure?" first: [question, action to run after confirming].
  const confirmations = {
    'delete-package': ['Delete this milestone and its drawings?', 'confirm-delete-package'],
    'void-cost': ['Void this expense? It remains in the activity history.', 'confirm-void'],
    'cancel-order': ['Cancel this purchase order without receiving it?', 'confirm-cancel-order'],
    advance: ['Move this project to the next stage? Records from the current stage will be locked.', 'confirm-advance']
  };
  const content = document.getElementById('content');
  // Light or dark theme, remembered on this device.
  let theme = 'light';
  try { theme = localStorage.getItem('constructflow.theme') === 'dark' ? 'dark' : 'light'; } catch (_) { /* Use the light theme when preferences are unavailable. */ }
  document.documentElement.dataset.theme = theme;

  // shell(): draws the header: logo, menu links for this role, theme switch, and account badge.
  function shell() {
    const visible = key => (navAllowed[user.role] || []).includes(key);
    const navigation = [['dashboard', 'Dashboard'], ['projects', 'Projects'], ['sales', 'Sales'], ['collections', 'Collections'],
      ['customers', 'Customers'], ['approvals', 'Approvals'], ['reports', 'Reports']].filter(([key]) => visible(key));
    const more = [['procurement', 'Procurement'], ['expenses', 'Expenses'], ['buyer', 'Buyer view'],
      ['team', 'Team'], ['activity', 'Activity log'], ['settings', 'Settings']].filter(([key]) => visible(key));
    const current = key => key === page || (key === 'projects' && ['project', 'project-form'].includes(page)) || (key === 'expenses' && page === 'expense-form');
    document.getElementById('header').innerHTML = `
      <a class="brand" href="${url('dashboard')}"><img src="${root}assets/constructflow-logo.png" alt="ConstructFlow — Project Management" width="181" height="48"></a>
      <nav aria-label="Main navigation">${navigation.map(([key, label]) => `<a href="${url(key)}"${current(key) ? ' aria-current="page"' : ''}>${label}</a>`).join('')}
      ${more.length ? `<details><summary>More</summary><div>${more.map(([key, label]) => `<a href="${url(key)}"${current(key) ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</div></details>` : ''}</nav>
      <div class="account">
        <button class="theme-toggle" type="button" data-action="toggle-theme" aria-label="Switch to ${theme === 'light' ? 'dark' : 'light'} mode">${icon(theme === 'light' ? 'moon' : 'sun')}</button>
        <a class="user-badge" href="${url('profile')}" title="Your account"><span class="user-avatar">${icon('user')}</span><span class="user-name">${escape(user.name)}<small>${escape(C.roleNames[user.role])}</small></span></a>
        <button class="sign-out" type="button" data-action="sign-out">Sign out</button>
      </div>`;
  }

  // The Administrator runs the system only: these pages, never project or sales records.
  const ADMINISTRATOR_PAGES = ['dashboard', 'team', 'settings', 'activity', 'profile'];

  // draw(): the current page from the records, then that page's after-render hook.
  function draw() {
    if (user.role === 'administrator' && !ADMINISTRATOR_PAGES.includes(page)) {
      content.innerHTML = CF.ui.unavailable('The Administrator account manages accounts, roles and settings only. Business records are for staff accounts.');
      return;
    }
    content.innerHTML = (CF.pages[page] || CF.pages.dashboard)(store.snapshot());
    CF.afterRender[page]?.();
  }

  // render(): draw(), or an explanation if the page cannot be drawn, so it never stays half-finished.
  function render() {
    try {
      draw();
    } catch (error) {
      console.error(error);
      content.innerHTML = problem('This page could not be shown', 'Something stopped this page from working. Your saved records are not affected.', ['Reload the page.', 'If it keeps happening, tell the Administrator what you were doing.'], button('Reload', 'reload'));
    }
  }
  // Modules that load data from the server after the first draw call this to draw again.
  CF.render = render;

  // True while a save is running. New saves are ignored until it ends, so a double click cannot book twice.
  let busy = false;
  // Set when the #tab changed during a save; the page is drawn again once the save ends.
  let redraw = false;
  // What the Retry button in the latest error message does.
  let retryLast = null;

  // startSaving(): shows "Saving…" and locks the form. Returns a function that puts everything back.
  function startSaving(form, trigger) {
    const submit = trigger || form?.querySelector('button[type="submit"]');
    const fields = form?.querySelector('fieldset');
    const label = submit?.textContent;
    if (submit) {
      submit.textContent = 'Saving…';
      submit.disabled = true;
    }
    if (fields) fields.disabled = true;
    return () => {
      if (submit) {
        submit.textContent = label;
        submit.disabled = false;
      }
      if (fields) fields.disabled = false;
    };
  }

  // explain(): the text shown for a failed save, with the next step when the message has none.
  function explain(error) {
    if (error.network) return "Can't reach ConstructFlow, so this may not have been saved. Check your internet connection, and check the list before you retry.";
    if (!error.status) {
      console.error(error);
      return 'Something stopped this page from working. Reload the page and try again.';
    }
    // Scoped staff may be refused for not being on the project or for their role; the server does not say which.
    const steps = ConstructFlowErrors.MESSAGES[403].steps;
    if (error.status === 403) return error.message + ' ' + (C.scopedRoles.includes(user.role) ? steps[0] + ' ' + steps[1] : steps[1]);
    // The server may have saved it before failing to answer, so the user checks before retrying.
    if (error.status >= 500) return error.message + ' This may have been saved; check the list before you retry.';
    return error.message;
  }

  // showError(): next to the form that failed (its input is kept), or in the message bar for a plain button.
  function showError(error, form, retry) {
    const text = explain(error);
    // Retry is only offered when the same request could work later, never for a rule or permission error.
    const again = error.network || error.status >= 500;
    retryLast = again ? retry : null;
    const retryButton = again ? button('Retry', 'retry') : '';
    if (!form) {
      notify(text, true);
      if (again) document.getElementById('message').insertAdjacentHTML('beforeend', retryButton);
      return;
    }
    let box = form.querySelector('.form-error');
    if (!box) {
      form.insertAdjacentHTML('beforeend', '<div class="message error form-error" role="alert" tabindex="-1"></div>');
      box = form.querySelector('.form-error');
    }
    box.innerHTML = escape(text) + retryButton;
    box.focus();
  }

  // refresh(): fetches the records again and gives the pages a new store.
  async function refresh() {
    CF.ctx.setStore(CF.api.clientStore(await CF.api.loadRecords(), user));
  }

  /* run(): runs a form or button handler, then draws the page again from fresh records.
     Handlers return nothing (show the default message), a message string, or STOP when they navigated away. */
  async function run(handler, args, {form = null, trigger = null, fallback}) {
    if (busy) {
      notify('Wait for the current save to finish, then try again.', true);
      return;
    }
    busy = true;
    redraw = false;
    notify('');
    const box = form?.querySelector('.form-error');
    if (box) box.innerHTML = '';
    const stopSaving = startSaving(form, trigger);
    let leaving = false;
    let failure = null;
    const before = location.href;
    try {
      const result = await handler(...args);
      /* A form that stops has opened another page, so it stays locked. A button that stops (an export) does not.
         If only the #hash changed, the page did not unload, so it must unlock. */
      leaving = result === STOP && Boolean(form) && location.href === before;
      if (result === STOP) return;
      const text = typeof result === 'string' ? result : fallback;
      if (store.changed) {
        try {
          await refresh();
        } catch (_) {
          // The save worked. The old form must go, or pressing it again would save twice.
          content.innerHTML = problem('Saved, but the page could not refresh', text, ['Do not enter it again.', 'Check your internet connection, then press Reload.'], button('Reload', 'reload'));
          return;
        }
      }
      redraw = false;
      render();
      notify(text);
    } catch (error) {
      failure = error;
    } finally {
      if (!leaving) {
        stopSaving();
        busy = false;
      }
    }
    if (!failure) return;
    // A lost answer or server error may hide a save that worked; reload the records so the list is current before Retry.
    if (failure.network || failure.status >= 500) {
      try {
        await refresh();
        if (!form) redraw = true;
      } catch (_) { /* Still offline; the message already says the list may be out of date. */ }
    }
    if (redraw) {
      // The user opened another tab meanwhile, so the form is gone; say it in the message bar instead.
      render();
      form = null;
      trigger = null;
    }
    showError(failure, form, () => run(handler, args, {form, trigger, fallback}));
  }

  // Every form submit: filter forms change the address; other forms go to their CF.forms handler.
  document.addEventListener('submit', event => {
    const target = event.target.closest('form[data-form]');
    if (!target) return;
    event.preventDefault();
    if (!target.reportValidity()) return;
    const data = Object.fromEntries(new FormData(target));
    if (target.dataset.form === 'filter') {
      const query = {};
      for (const key of ['project', 'sale', 'customer', 'voided', 'filter']) if (params.get(key) && !(key in data)) query[key] = params.get(key);
      Object.entries(data).forEach(([key, value]) => {if (value) query[key] = value;});
      navigate(url(page, query));
      return;
    }
    const handler = CF.forms[target.dataset.form];
    if (!handler) return;
    run(handler, [data, target.dataset.project, target.dataset.id], {form: target, fallback: 'Record saved. Related totals and lists have been updated.'});
  });

  // The button that opened the confirmation dialog; it shows "Saving…" after Confirm.
  let opener = null;

  // confirmAction(): opens the confirmation dialog and remembers which action to run on Confirm.
  function confirmAction(title, action, recordId, pid) {
    document.getElementById('confirmation-title').textContent = title;
    Object.assign(document.getElementById('confirmation-action').dataset, {action, id: recordId, project: pid});
    document.getElementById('confirmation').showModal();
  }

  // Every button click with data-action: theme, print, dialogs, confirmations, or a CF.actions handler.
  document.addEventListener('click', event => {
    const target = event.target.closest('button[data-action]');
    if (!target || target.disabled) return;
    const {action, id: recordId, project: pid} = target.dataset;
    if (action === 'toggle-theme') {
      theme = theme === 'light' ? 'dark' : 'light';
      document.documentElement.dataset.theme = theme;
      try { localStorage.setItem('constructflow.theme', theme); } catch (_) { /* The theme still applies for this page. */ }
      target.innerHTML = icon(theme === 'light' ? 'moon' : 'sun');
      target.setAttribute('aria-label', 'Switch to ' + (theme === 'light' ? 'dark' : 'light') + ' mode');
      return;
    }
    if (action === 'print') {window.print(); return;}
    if (action === 'sign-out') {
      api('POST', '/api/auth/logout').then(() => location.replace(root + 'auth/login.html'), error => notify(error.message, true));
      return;
    }
    if (action === 'reload') {location.reload(); return;}
    if (action === 'retry') {
      // In a form, submit it again so corrected input is sent; otherwise repeat the button's action.
      const failed = target.closest('form[data-form]');
      if (failed) failed.requestSubmit();
      else retryLast?.();
      return;
    }
    if (action === 'close-dialog') {document.getElementById('confirmation').close(); return;}
    if (confirmations[action]) {opener = target; confirmAction(...confirmations[action], recordId, pid); return;}
    const handler = CF.actions[action];
    if (!handler) return;
    const confirmed = target.id === 'confirmation-action';
    document.getElementById('confirmation').close();
    run(handler, [pid, recordId], {trigger: confirmed ? opener : target, fallback: 'Record updated.'});
  });

  // Dropdown changes: the drawing list that follows the chosen milestone.
  document.addEventListener('change', event => {
    const target = event.target;
    const siteForm = target.closest?.('[data-form="site-log"]');
    if (siteForm && target.name === 'packageId') {
      const project = store.project(siteForm.dataset.project);
      const drawings = project.drawings.filter(item => item.packageId === target.value && item.approved);
      siteForm.elements.drawingId.innerHTML = '<option value="">No drawing reference</option>' + drawings.map(drawing => `<option value="${escape(drawing.id)}">${escape(drawing.reference)} · Rev ${escape(drawing.revision)}</option>`).join('');
    }
  });

  // Typing in the expense form updates its live total.
  document.addEventListener('input', event => {
    if (event.target.closest?.('[data-form="cost"]')) CF.afterRender['expense-form']();
  });
  // Re-render when the #tab changes; during a save, wait until it ends.
  let ready = false;
  window.addEventListener('hashchange', () => {
    if (!ready) return;
    if (busy) redraw = true;
    else if (store.changed) location.reload();
    else render();
  });
  // Back on this tab: fetch records again, since another tab may have saved. Forms are not redrawn, so typed input is kept.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !ready || busy || store.changed) return;
    refresh().then(() => {
      if (!busy && !content.querySelector('form[data-form]:not([data-form="filter"])')) render();
    }, () => { /* Offline; the next save or reload will report it. */ });
  });
  // Coming back with the browser's Back button restores an old copy of the page; load it fresh.
  window.addEventListener('pageshow', event => {if (event.persisted) location.reload();});

  // Leaving the page cancels its requests; that is not a connection problem, so no error page then.
  let unloading = false;
  window.addEventListener('beforeunload', () => {unloading = true;});

  // leaveFor(): the page cannot start, so show the error page that fits. Server errors are 500; no answer is 503.
  function leaveFor(error) {
    if (unloading && error.network) return;
    const code = error.network || [502, 503, 504].includes(error.status) ? 503 : error.status >= 500 ? 500 : error.status || 'other';
    location.replace(root + 'error.html?code=' + code + '&from=' + CF.api.here());
  }

  /* Start-up: ask the server who is signed in, then load the records and draw the header and page.
     Not signed in: go to the login page, which brings the user back here. Any other failure: the error page. */
  async function start() {
    // Records from the old browser-only version stay in localStorage untouched; nothing reads them, but nothing is lost.
    const slow = setTimeout(() => {
      content.innerHTML = '<p class="loading">Still loading. The server may be starting up, which takes about 30 seconds.</p>';
    }, 5000);
    try {
      Object.assign(user, (await api('GET', '/api/auth/me')).user);
      await refresh();
    } catch (error) {
      if (error.status === 401) location.replace(root + 'auth/login.html?from=' + CF.api.here());
      else leaveFor(error);
      return;
    } finally {
      clearTimeout(slow);
    }
    shell();
    render();
    content.removeAttribute('aria-busy');
    ready = true;
  }
  CF.ready = start();
});
