/* Rendering and event integration checks. Run from the project root: node tests/ui.test.cjs */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const ROOT = path.join(__dirname, '..');
const ConstructFlow = require('../core/store.js');
const {routes: API_ROUTES, argsFrom} = require('../core/routes.js');
const {filterRecords, canUseProject} = require('../server/scope.js');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const scriptsOf = html => [...html.matchAll(/<script src="(?:\.\.\/)*([^"]+)" defer><\/script>/g)].map(match => match[1]);
const scripts = scriptsOf(read('index.html')).map(file => new vm.Script(read(file), {filename: file}));

function memoryStorage() {
  const values = new Map();
  return {getItem: key => values.get(key) || null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key)};
}

// The accounts the fake server returns from GET /api/users.
const TEAM = [
  {id: 'u-administrator', name: 'Farhana Chowdhury', email: 'administrator@example.com', role: 'administrator', active: true, projects: []},
  {id: 'u-md', name: 'Mahmud Rahman', email: 'md@example.com', role: 'md', active: true, projects: []},
  {id: 'u-sales', name: 'Sadia Islam', email: 'sales@example.com', role: 'sales', active: true, projects: ['sample-lakeview']},
  {id: 'u-viewer', name: 'Nusrat Jahan', email: 'viewer@example.com', role: 'viewer', active: false, projects: []}
];

// settle(): lets the fake server's answers and the page's follow-up work finish.
const settle = async () => {for (let i = 0; i < 12; i++) await new Promise(resolve => setImmediate(resolve));};

// recordsIn(): the fake database. storage stands in for the app_state row; it starts with the sample projects.
const recordsIn = storage => ConstructFlow.createStore(storage, 'md').snapshot();

/* fakeApi(): the server side of core/routes.js, with the real permissions, scope and business rules.
   Returns [status, body], or null when the address is not in the route table. */
function fakeApi(storage, user, method, path, body) {
  if (method === 'GET' && path === '/api/records') return [200, {records: filterRecords(recordsIn(storage), user)}];
  for (const [name, route] of Object.entries(API_ROUTES)) {
    const pattern = new RegExp('^' + route.path.replace(/\{\/:(\w+)\}/g, '(?:/(?<$1>[^/]+))?').replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$');
    const match = route.method === method && path.match(pattern);
    if (!match) continue;
    if (!ConstructFlow.permissions[route.need].includes(user.role)) return [403, {error: 'You do not have access to this.'}];
    if (match.groups?.projectId && !canUseProject(user, match.groups.projectId)) return [403, {error: 'You are not assigned to this project.'}];
    try {
      return [200, {result: ConstructFlow.createStore(storage, user)[name](...argsFrom(name, match.groups || {}, body))}];
    } catch (error) {
      return [400, {error: error.message}];
    }
  }
  return null;
}

/* Boots a page in a sandbox. ?role= in the route picks the signed-in user (default: the MD);
   projects= limits a staff role to those projects (default: all). role=signed-out makes GET /api/auth/me answer 401.
   storage is the fake database; local is the browser's localStorage. requests lists every call to the fake server.
   fail(method, path) may return a status, or 'offline', to make that request fail. */
async function boot(route, storage = memoryStorage(), {fail = () => 0, local = memoryStorage()} = {}) {
  const listeners = {};
  const requests = [];
  const query = new URL('http://localhost/' + route).searchParams;
  const role = query.get('role') || 'md';
  const projects = ConstructFlow.scopedRoles.includes(role) ? query.get('projects')?.split(',') || recordsIn(storage).projects.map(project => project.id) : [];
  const me = {id: 'u-' + role, name: 'Test ' + role, email: role + '@example.com', role, projects};
  // Set hold to a promise to keep the next answers waiting, as a slow network does.
  const control = {hold: null, fail};
  const fetch = async (path, options = {}) => {
    const method = options.method || 'GET';
    const body = options.body ? JSON.parse(options.body) : undefined;
    requests.push({method, path, body, headers: options.headers || {}});
    const answer = (status, data) => ({ok: status < 400, status, json: async () => data});
    if (control.hold) await control.hold;
    const failure = control.fail(method, path);
    if (failure === 'offline') throw new TypeError('Failed to fetch');
    if (failure) return answer(failure, {error: 'Server message ' + failure});
    if (path === '/api/auth/me') {
      return role === 'signed-out' ? answer(401, {error: 'You are signed out.'}) :
        answer(200, {user: me});
    }
    if (path === '/api/users' && method === 'GET') return answer(200, {users: TEAM});
    if (path === '/api/users' && method === 'POST' && body.email === 'taken@example.com') return answer(400, {error: 'An account with this email already exists.'});
    if (path.startsWith('/api/users') || path === '/api/auth/logout') return answer(200, {ok: true});
    // Through JSON both ways, as on the network.
    const reply = fakeApi(storage, me, method, path, body);
    return reply ? answer(reply[0], JSON.parse(JSON.stringify(reply[1]))) : answer(404, {error: 'Not found.'});
  };
  const elements = new Map();
  const html = read(route.split(/[?#]/)[0]);
  const body = {dataset: {page: html.match(/data-page="([^"]*)"/)[1], root: html.match(/data-root="([^"]*)"/)[1]}};
  let address = new URL('http://localhost/' + route);
  const location = {
    get href() {return address.href;}, set href(value) {address = new URL(value, address.href);},
    get pathname() {return address.pathname;}, get search() {return address.search;},
    get protocol() {return address.protocol;},
    get hash() {return address.hash;}, set hash(value) {address.hash = value;},
    replace(value) {this.href = value;}
  };
  const element = id => {
    if (!elements.has(id)) elements.set(id, {
      innerHTML: '', textContent: '', dataset: {}, focus() {}, close() {}, showModal() {}, removeAttribute() {},
      insertAdjacentHTML(where, html) {this.added = html;}
    });
    return elements.get(id);
  };
  const document = {
    documentElement: {dataset: {}}, body,
    getElementById: element, querySelector: () => null,
    addEventListener(type, handler) { (listeners[type] ||= []).push(handler); }
  };
  const context = vm.createContext({
    document, location, URL, URLSearchParams, Date, fetch,
    sessionStorage: memoryStorage(), localStorage: local, setTimeout: () => 0, clearTimeout() {},
    window: {addEventListener() {}}, console,
    FormData: class {
      constructor(form) {this.values = form.values;}
      [Symbol.iterator]() {return Object.entries(this.values)[Symbol.iterator]();}
    }
  });
  for (const script of scripts) script.runInContext(context);
  // The last listener is app.js; core/error.js also registers one, which only acts on the error page.
  listeners.DOMContentLoaded.at(-1)();
  await settle();
  let lastForm = null;
  return {
    requests, settle, control,
    html: () => element('content').innerHTML,
    header: () => element('header').innerHTML,
    href: () => location.href,
    // The error next to the last submitted form, or the message bar.
    message: () => lastForm?.box?.innerHTML || element('message').textContent,
    messageExtra: () => element('message').added || '',
    form: () => lastForm,
    routes: () => context.CF.ctx.routes,
    async submit(name, values, project = '', recordId = '') {
      const parts = {'button[type="submit"]': {textContent: 'Save', disabled: false}, fieldset: {disabled: false}};
      const target = {
        dataset: {form: name, project, id: recordId}, values, parts, box: null, reportValidity: () => true, closest() {return this;},
        querySelector: selector => selector === '.form-error' ? target.box : parts[selector] || null,
        insertAdjacentHTML() {target.box = {innerHTML: '', focus() {}};}
      };
      lastForm = target;
      for (const handler of listeners.submit || []) handler({target, preventDefault() {}});
      await settle();
    },
    // Clicks the confirmation button with the action wired by the dialog.
    async confirm() {
      const target = element('confirmation-action');
      target.id = 'confirmation-action';
      target.closest = () => target;
      for (const handler of listeners.click || []) handler({target});
      await settle();
    },
    click(target) {
      for (const handler of listeners.click || []) handler({target});
    },
    async action(action, project, recordId) {
      lastForm = null;
      const target = {textContent: action, dataset: {action, project, id: recordId}, closest() {return this;}};
      for (const handler of listeners.click || []) handler({target});
      await settle();
    }
  };
}

(async () => {
// Every app page is a module page: it names a known route and loads the same scripts as index.html.
// Standalone pages (the error and sign-in pages) load no app scripts and are checked in tests/server.test.cjs.
const STANDALONE = ['error.html', 'auth/login.html'];
const routes = (await boot('index.html')).routes();
const htmlFiles = fs.readdirSync(ROOT, {recursive: true}).map(file => file.split(path.sep).join('/'))
  .filter(file => file.endsWith('.html') && !/^(node_modules|\.git)\//.test(file) && !STANDALONE.includes(file));
assert.deepEqual(htmlFiles.slice().sort(), Object.values(routes).sort(), 'Every route has exactly one HTML page');
for (const [route, file] of Object.entries(routes)) {
  const html = read(file);
  assert.equal(html.match(/data-page="([^"]*)"/)[1], route, file);
  assert.equal(html.match(/data-root="([^"]*)"/)[1], file.includes('/') ? '../' : '', file);
  assert.deepEqual(scriptsOf(html), scriptsOf(read('index.html')), file + ' loads the same scripts');
  for (const asset of [...html.matchAll(/(?:src|href)="([^"#]+)"/g)].map(match => match[1])) {
    assert.ok(fs.existsSync(path.join(ROOT, path.dirname(file), asset)), file + ' links to missing ' + asset);
  }
}

const storage = memoryStorage();
const store = () => ConstructFlow.createStore(storage);
const today = ConstructFlow.dhakaDay();
const clean = (html, route) => {
  assert.doesNotMatch(html, /undefined|NaN|\[object Object\]|This page could not be shown/, route);
  return html;
};

for (const route of [
  'index.html', 'projects/index.html', 'projects/form.html', 'projects/form.html?project=sample-lakeview',
  'sales/index.html', 'sales/index.html?project=sample-lakeview&status=Booked', 'collections/index.html', 'collections/index.html?project=sample-seabreeze',
  'customers/index.html', 'customers/buyer.html', 'reports/index.html', 'reports/index.html?type=inventory&project=sample-lakeview',
  'reports/index.html?type=pnl&project=sample-lakeview', 'reports/index.html?type=collection', 'procurement/index.html', 'approvals/index.html',
  'expenses/index.html', 'expenses/index.html?project=sample-lakeview', 'expenses/form.html?project=sample-lakeview', 'expenses/form.html',
  'admin/team.html', 'admin/team.html?user=u-sales', 'admin/team.html?role=administrator&user=u-sales', 'admin/settings.html?role=administrator', 'admin/activity.html', 'admin/activity.html?filter=costs',
  'expenses/index.html?voided=1', 'admin/profile.html'
]) {
  const app = (await boot(route, storage));
  assert.ok(clean(app.html(), route).length > 100, route + ' should render');
  assert.match(app.header(), /Dashboard/);
}
const sample = store().snapshot();
const signed = sample.sales.find(sale => sale.projectId === 'sample-lakeview' && sale.status === 'Agreement signed');
for (const route of ['sales/index.html?sale=' + signed.id, 'reports/index.html?type=statement&sale=' + signed.id, 'reports/index.html?type=receipt&receipt=' + sample.receipts[0].id,
  'customers/index.html?customer=' + sample.customers[0].id, 'customers/buyer.html?customer=' + signed.customerId]) {
  clean((await boot(route, storage)).html(), route);
}

for (const id of ['sample-lakeview', 'sample-seabreeze', 'sample-shapla', 'sample-greenhaven', 'sample-purbachal']) {
  for (const tab of ['overview', 'land', 'permits', 'units', 'sales', 'construction', 'procurement', 'costs', 'handover']) {
    const route = 'projects/workspace.html?project=' + id + '#' + tab;
    clean((await boot(route, storage)).html(), route);
  }
}
const lakeUnits = (await boot('projects/workspace.html?project=sample-lakeview#units', storage)).html();
assert.match(lakeUnits, /unit-landowner/);
assert.match(lakeUnits, /unit-sold/);
assert.match((await boot('projects/workspace.html?project=sample-greenhaven#sales', storage)).html(), /Sales blocked/);
assert.match((await boot('projects/workspace.html?project=sample-seabreeze#handover', storage)).html(), /Open defect/);
assert.match((await boot('projects/workspace.html?project=sample-shapla#handover', storage)).html(), /Final summary/);
assert.match((await boot('projects/workspace.html?project=sample-lakeview#construction', storage)).html(), /Gas riser|gas riser/);
const dashboard = (await boot('index.html', storage)).html();
assert.match(dashboard, /Overdue buyers/);
assert.match(dashboard, /৳ [\d.]+ crore/);
assert.match((await boot('collections/index.html', storage)).html(), /Farzana Akter|Shafiqul Islam/);
assert.match((await boot('approvals/index.html', storage)).html(), /Gas riser relocation/);
assert.match((await boot('procurement/index.html', storage)).html(), /Meghna Cement Dealer/);
assert.match((await boot('admin/team.html', storage)).html(), /Sadia Islam/);

// A new project travels from land to a signed sale through the pages.
const add = (await boot('projects/form.html', storage));
await add.submit('add-project', {name: 'Connected Tower', location: 'Road 1, Gulshan', authority: 'RAJUK', start: ConstructFlow.addDays(today, -30), end: ConstructFlow.addDays(today, 700), costBudget: '30000000'});
const createdId = new URL(add.href()).searchParams.get('project');
assert.ok(createdId, 'Create should navigate to the new project');
assert.match(add.href(), /#land$/);
assert.match((await boot('projects/index.html', storage)).html(), /Connected Tower/);
const land = (await boot('projects/workspace.html?project=' + createdId + '#land', storage));
await land.submit('landowner', {name: 'Plot Owner', nid: '1980123456', phone: '01722000000'}, createdId);
await land.submit('jv', {mouza: 'Gulshan', dagNo: 'RS 9', khatianNo: '10', areaKatha: '4', developerShare: '50', signingMoney: '2000000', monthlyRent: '20000', agreementDate: today, deedNo: 'JV-77'}, createdId);
const overview = (await boot('projects/workspace.html?project=' + createdId, storage));
await overview.action('advance', createdId, '');
await overview.action('confirm-advance', createdId, '');
assert.equal(store().project(createdId).status, 'Approval');

const permits = (await boot('projects/workspace.html?project=' + createdId + '#permits', storage));
for (const type of ConstructFlow.requiredPermits) await permits.submit('permit', {type, refNo: 'R-' + type.length, submittedAt: today, fee: '1000'}, createdId);
for (const permit of store().project(createdId).permits) await permits.submit('permit-decision', {decision: 'Approved', date: today}, createdId, permit.id);
assert.ok(store().project(createdId).permits.every(permit => permit.status === 'Approved'));

const units = (await boot('projects/workspace.html?project=' + createdId + '#units', storage));
await units.submit('building', {storeys: '2', basements: '0', parkingSlots: '4', code0: 'A', size0: '1200', beds0: '3', code1: 'B', size1: '1200', beds1: '3', code2: '', size2: '', beds2: ''}, createdId);
const labels = Object.fromEntries(store().project(createdId).units.map(item => [item.label, item.id]));
assert.deepEqual(Object.keys(labels), ['1A', '1B', '2A', '2B']);
await units.submit('allocate', {['unit_' + labels['1A']]: 'on', ['unit_' + labels['1B']]: 'on'}, createdId);
await units.submit('pricing', {ratePerSft: '12000', parkingPrice: '700000', utilityCharge: '150000'}, createdId);
assert.match((await boot('projects/workspace.html?project=' + createdId + '&unit=' + labels['2A'] + '#units', storage)).html(), /Book this flat/);
await (await boot('projects/workspace.html?project=' + createdId + '#construction', storage)).submit('package', {name: 'Structure', weight: '2', start: today, end: ConstructFlow.addDays(today, 200)}, createdId);
const planned = store().project(createdId).packages[0];
const editor = await boot('projects/workspace.html?project=' + createdId + '&milestone=' + planned.id + '#construction', storage);
assert.match(editor.html(), /data-form="edit-package"/);
assert.match(editor.html(), /Update history/);
assert.match(editor.html(), /<h2>Structure<\/h2>/);
const readonlyMilestone = await boot('projects/workspace.html?project=' + createdId + '&milestone=' + planned.id + '&role=viewer#construction', storage);
assert.match(readonlyMilestone.html(), /Update history/);
assert.doesNotMatch(readonlyMilestone.html(), /data-form=/);
await editor.submit('edit-package', {name: 'Structure', weight: '3', start: today, end: ConstructFlow.addDays(today, 200)}, createdId, planned.id);
assert.equal(store().project(createdId).packages[0].weight, 3);
await editor.submit('package', {name: 'Temporary', weight: '1', start: today, end: today}, createdId);
const temporary = store().project(createdId).packages.find(item => item.name === 'Temporary');
const deletion = await boot('projects/workspace.html?project=' + createdId + '&milestone=' + temporary.id + '#construction', storage);
assert.match(deletion.html(), /data-action="delete-package"/);
await deletion.action('delete-package', createdId, temporary.id);
assert.ok(store().project(createdId).packages.some(item => item.id === temporary.id));
await deletion.confirm();
assert.ok(!new URL(deletion.href()).searchParams.has('milestone'));
assert.ok(!store().project(createdId).packages.some(item => item.id === temporary.id));

const people = (await boot('customers/index.html', storage));
await people.submit('customer', {name: 'New Buyer', phone: '01733000000', nid: '1990111222', email: '', address: 'Gulshan'});
const buyerId = new URL(people.href()).searchParams.get('customer');
assert.ok(buyerId, 'Adding a customer opens the profile');
const salesTab = (await boot('projects/workspace.html?project=' + createdId + '#sales', storage));
await salesTab.submit('booking', {unitId: labels['2A'], customerId: buyerId, date: today, rate: '12000', parking: '1', bookingMoney: '200000', downPayment: '1000000', discount: '0', planType: 'milestone', installments: '', firstDue: ''}, createdId);
const saleId = new URL(salesTab.href()).searchParams.get('sale');
assert.ok(saleId, 'Booking opens the sale');
const saleView = (await boot('sales/index.html?sale=' + saleId, storage));
assert.match(clean(saleView.html(), 'sale'), /On completion: Structure/);
await saleView.submit('receipt', {amount: '1200000', date: today, method: 'Cheque', ref: 'Cheque 55'}, createdId, saleId);
assert.match(saleView.message(), /MR-\d{4}/);
await saleView.submit('agreement', {date: today}, createdId, saleId);
assert.equal(store().snapshot().sales.find(item => item.id === saleId).status, 'Agreement signed');
assert.match((await boot('collections/index.html?project=' + createdId, storage)).html(), /New Buyer/);
assert.match((await boot('customers/buyer.html?customer=' + buyerId, storage)).html(), /Welcome, New Buyer/);
assert.match((await boot('index.html', storage)).html(), /Connected Tower/);

// Links point straight at each module's own page.
assert.match((await boot('index.html', storage)).header(), /href="projects\/index\.html"/);
assert.match((await boot('sales/index.html?sale=' + saleId, storage)).html(), /New Buyer/);

// Roles see the same pages but can only change their own records.
const viewer = (await boot('projects/workspace.html?project=' + createdId + '&role=viewer#costs', storage));
await viewer.submit('change', {title: 'Blocked', reason: 'Not allowed', amount: '1'}, createdId);
assert.match(viewer.message(), /You do not have access to this\. .*ask the Administrator/);
assert.doesNotMatch((await boot('projects/index.html?role=viewer', storage)).html(), />Start a project</);
const salesRole = (await boot('sales/index.html?role=sales&sale=' + saleId, storage));
await salesRole.submit('receipt', {amount: '1', date: today, method: 'Cash', ref: ''}, createdId, saleId);
assert.match(salesRole.message(), /You do not have access to this/);
assert.match((await boot('index.html?role=accounts', storage)).html(), /Receive payment/);
assert.match((await boot('admin/team.html?role=pm', storage)).html(), /Only the Administrator and the Managing Director/);

// Buttons, forms, and navigation follow the role, as the dashboard does.
const tabsOf = async (project, role) => (await Promise.all(['overview', 'land', 'permits', 'units', 'sales', 'construction', 'procurement', 'costs', 'handover']
  .map(async tab => (await boot('projects/workspace.html?project=' + project + '&role=' + role + '#' + tab, storage)).html()))).join('\n');
const forms = html => new Set([...html.matchAll(/data-form="([\w-]+)"/g)].map(match => match[1]));
const actions = html => new Set([...html.matchAll(/data-action="([\w-]+)"/g)].map(match => match[1]));
for (const project of ['sample-lakeview', 'sample-seabreeze', 'sample-greenhaven']) {
  const viewerHtml = await tabsOf(project, 'viewer');
  assert.deepEqual([...forms(viewerHtml)], [], 'Viewer sees no forms on ' + project);
  assert.deepEqual([...actions(viewerHtml)].filter(name => name !== 'toggle-theme'), [], 'Viewer sees no action buttons on ' + project);
}
const pmForms = forms(await tabsOf('sample-lakeview', 'pm'));
assert.ok(pmForms.has('site-log') && pmForms.has('material-request'));
assert.doesNotMatch(await tabsOf('sample-lakeview', 'pm'), /Drawing register|Register drawing|name="(?:labour|weather|drawingId)"/);
assert.ok(!pmForms.has('booking') && !pmForms.has('receipt') && !pmForms.has('pricing') && !pmForms.has('rfi-response'));
const salesForms = forms(await tabsOf('sample-lakeview', 'sales'));
assert.ok(salesForms.has('booking') && salesForms.has('pricing'));
assert.ok(!salesForms.has('site-log') && !salesForms.has('purchase-order') && !salesForms.has('change'));
const lakeSaleId = store().snapshot().sales.find(item => item.status === 'Agreement signed' && item.projectId === 'sample-lakeview').id;
assert.ok(forms((await boot('sales/index.html?role=accounts&sale=' + lakeSaleId, storage)).html()).has('receipt'));
assert.ok(!forms((await boot('sales/index.html?role=sales&sale=' + lakeSaleId, storage)).html()).has('receipt'));
assert.ok(!forms((await boot('sales/index.html?role=sales&sale=' + lakeSaleId, storage)).html()).has('cancel-sale'));
assert.ok(forms((await boot('sales/index.html?sale=' + lakeSaleId, storage)).html()).has('cancel-sale'));
assert.ok(actions((await boot('approvals/index.html', storage)).html()).has('approve-change'));
assert.ok(!actions((await boot('approvals/index.html?role=pm', storage)).html()).has('approve-change'));
const navFor = async role => (await boot('index.html?role=' + role, storage)).header();
assert.match((await navFor('md')), />Approvals<[\s\S]*Team/);
assert.doesNotMatch((await navFor('md')), /Settings/);
assert.doesNotMatch((await navFor('administrator')), />Projects<|>Sales<|>Reports</);
assert.match((await navFor('administrator')), /Team[\s\S]*Activity log[\s\S]*Settings/);
assert.doesNotMatch((await navFor('pm')), />Sales<|>Customers<|>Collections<|>Approvals<|Team/);
assert.match((await navFor('pm')), />Procurement</);
assert.match((await navFor('sales')), />Sales<[\s\S]*>Customers</);
assert.doesNotMatch((await navFor('sales')), />Approvals<|Settings|Procurement/);
assert.doesNotMatch((await navFor('accounts')), />Sales<|>Customers<|>Approvals<|Team/);
assert.match((await navFor('accounts')), />Collections<[\s\S]*Expenses/);
assert.doesNotMatch((await navFor('viewer')), /Team|Activity log|Settings/);
assert.match((await boot('projects/workspace.html?project=sample-lakeview&role=sales', storage)).html(), /Signed in as Sales Executive/);

// Sign-in: no session sends the visitor to the login page, which brings them back afterwards.
const signedOut = await boot('sales/index.html?role=signed-out&sale=1', storage);
assert.equal(new URL(signedOut.href()).pathname, '/auth/login.html');
assert.equal(new URL(signedOut.href()).searchParams.get('from'), '/sales/index.html?role=signed-out&sale=1');
const header = (await boot('index.html?role=sales', storage)).header();
assert.match(header, /Test sales<small>Sales Executive<\/small>/);
assert.match(header, /data-action="sign-out"/);
assert.doesNotMatch(header, /role-select|View as/);
const leaving = await boot('index.html', storage);
await leaving.action('sign-out');
await leaving.settle();
assert.deepEqual(leaving.requests.at(-1).method + ' ' + leaving.requests.at(-1).path, 'POST /api/auth/logout');
assert.equal(leaving.requests.at(-1).headers['content-type'], 'application/json');
assert.match(leaving.href(), /auth\/login\.html$/);

// The Administrator runs the system: no business pages, a system dashboard, and the account forms.
assert.match((await boot('sales/index.html?role=administrator', storage)).html(), /manages accounts, roles and settings only/);
assert.match((await boot('projects/workspace.html?project=sample-lakeview&role=administrator', storage)).html(), /have access to this page/);
assert.match((await boot('index.html?role=administrator', storage)).html(), /Administrator dashboard/);
assert.doesNotMatch((await boot('index.html?role=administrator', storage)).html(), /Overdue buyers|crore/);
assert.match((await boot('admin/settings.html', storage)).html(), /Only the Administrator can change settings/);

const adminTeam = await boot('admin/team.html?role=administrator', storage);
assert.match(adminTeam.html(), /Farhana Chowdhury <small>\(you\)<\/small>|Sadia Islam/);
assert.match(adminTeam.html(), /Deactivated/);
assert.match(adminTeam.html(), /data-form="new-user"/);
await adminTeam.submit('new-user', {name: 'New Person', email: 'new@example.com', role: 'pm', password: 'temporary1'});
await adminTeam.settle();
assert.deepEqual(adminTeam.requests.find(item => item.method === 'POST' && item.path === '/api/users').body, {name: 'New Person', email: 'new@example.com', role: 'pm', password: 'temporary1'});
assert.match(adminTeam.message(), /Account created for New Person/);
await adminTeam.submit('new-user', {name: 'Copy', email: 'taken@example.com', role: 'pm', password: 'temporary1'});
await adminTeam.settle();
assert.match(adminTeam.message(), /already exists/);

const editSales = await boot('admin/team.html?role=administrator&user=u-sales', storage);
assert.ok(['edit-user', 'password', 'assign'].every(name => editSales.html().includes(`data-form="${name}"`)));
await editSales.submit('edit-user', {name: 'Sadia Islam', role: 'sales', active: 'false'}, '', 'u-sales');
await editSales.submit('assign', {project_x: 'on', 'project_sample-lakeview': 'on', 'project_sample-seabreeze': 'on'}, '', 'u-sales');
await editSales.settle();
assert.deepEqual(editSales.requests.find(item => item.method === 'PATCH').body, {name: 'Sadia Islam', role: 'sales', active: false});
assert.deepEqual(editSales.requests.find(item => item.method === 'PUT').body, {projects: ['x', 'sample-lakeview', 'sample-seabreeze']});
assert.equal(editSales.requests.find(item => item.method === 'PUT').path, '/api/users/u-sales/projects');

// The MD assigns projects but does not manage accounts.
const mdTeam = await boot('admin/team.html?user=u-sales', storage);
assert.match(mdTeam.html(), /data-form="assign"/);
assert.doesNotMatch(mdTeam.html(), /data-form="(new-user|edit-user|password)"/);
assert.match((await boot('admin/team.html?role=pm', storage)).html(), /have access to this page/);

// Records come from the server only: nothing is written to the browser, and the old local copy is left untouched.
const local = memoryStorage();
local.setItem(ConstructFlow.STORAGE_KEY, 'old records');
const fresh = await boot('index.html', storage, {local});
assert.equal(local.getItem(ConstructFlow.STORAGE_KEY), 'old records');
assert.deepEqual(fresh.requests.map(item => item.method + ' ' + item.path), ['GET /api/auth/me', 'GET /api/records']);

// The page shows only what the server sent: an unassigned project is not there, and the card says what to do.
const scoped = '&role=pm&projects=sample-lakeview';
assert.doesNotMatch((await boot('projects/index.html?a=1' + scoped, storage)).html(), /Sea Breeze/);
const hidden = (await boot('projects/workspace.html?project=sample-seabreeze' + scoped, storage)).html();
assert.match(hidden, /Project not found[\s\S]*ask the Managing Director to add you/);
for (const route of ['sales/index.html?sale=x', 'customers/index.html?customer=x', 'customers/buyer.html?customer=x', 'reports/index.html?type=pnl&project=x',
  'reports/index.html?type=statement&sale=x', 'reports/index.html?type=receipt&receipt=x', 'expenses/form.html?cost=x', 'expenses/form.html?project=x', 'projects/form.html?project=x']) {
  assert.match((await boot(route, storage)).html(), /not found<\/h1>/, route);
}
// Every page still draws for every role with scoped records.
for (const role of ConstructFlow.roles) {
  for (const file of Object.values(routes)) {
    const route = file + '?role=' + role + '&projects=sample-lakeview';
    clean((await boot(route, storage)).html(), route);
  }
}
assert.doesNotMatch((await boot('admin/activity.html?role=administrator', storage)).html(), /workspace\.html/, 'The Administrator gets no project links');
const adminSettings = await boot('admin/settings.html?role=administrator', storage);
await adminSettings.submit('option', {kind: 'units', value: 'bundle'});
assert.match(adminSettings.html(), /<li>bundle<\/li>/);

// A refused save: the rule's message sits next to the form, and the page (with the input) is not redrawn.
const site = await boot('projects/workspace.html?project=sample-lakeview#costs', storage);
const beforeSave = site.html();
await site.submit('change', {title: 'Nothing', reason: 'Zero', amount: '0'}, 'sample-lakeview');
assert.match(site.form().box.innerHTML, /non-zero amount/);
assert.doesNotMatch(site.form().box.innerHTML, /Retry/);
assert.equal(site.html(), beforeSave);
assert.deepEqual(site.form().parts, {'button[type="submit"]': {textContent: 'Save', disabled: false}, fieldset: {disabled: false}});

// Saving: the button says so and is locked, and a second click sends nothing.
let letGo;
site.control.hold = new Promise(resolve => {letGo = resolve;});
await site.submit('change', {title: 'Extra rod', reason: 'Design', amount: '1000'}, 'sample-lakeview');
assert.deepEqual(site.form().parts, {'button[type="submit"]': {textContent: 'Saving…', disabled: true}, fieldset: {disabled: true}});
await site.submit('change', {title: 'Extra rod', reason: 'Design', amount: '1000'}, 'sample-lakeview');
letGo();
site.control.hold = null;
await site.settle();
assert.equal(site.requests.filter(item => item.path.endsWith('/changes') && item.body.title === 'Extra rod').length, 1);
assert.match(site.html(), /Extra rod/, 'The page shows the new records');
assert.equal(site.requests.at(-1).path, '/api/records');

// Server or network failure on save: explained next to the form, with Retry.
site.control.fail = method => method === 'POST' ? 500 : 0;
await site.submit('change', {title: 'Lost', reason: 'x', amount: '5'}, 'sample-lakeview');
assert.match(site.form().box.innerHTML, /Server message 500[\s\S]*data-action="retry"/);
site.control.fail = method => method === 'POST' ? 'offline' : 0;
await site.submit('change', {title: 'Lost', reason: 'x', amount: '5'}, 'sample-lakeview');
assert.match(site.form().box.innerHTML, /may not have been saved[\s\S]*data-action="retry"/);
// A button has no form: the message bar shows the error, and Retry repeats the action.
const pending = store().project('sample-lakeview').changes.find(change => change.title === 'Extra rod');
await site.action('approve-change', 'sample-lakeview', pending.id);
assert.match(site.messageExtra(), /data-action="retry"/);
site.control.fail = () => 0;
const retry = {textContent: 'Retry', dataset: {action: 'retry'}, closest(selector) {return selector.startsWith('form') ? null : this;}};
site.click(retry);
await site.settle();
assert.equal(store().project('sample-lakeview').changes.find(change => change.id === pending.id).status, 'Approved');
// The save worked but the refresh did not: the form is gone, so it cannot be sent twice.
site.control.fail = method => method === 'GET' ? 'offline' : 0;
await site.submit('change', {title: 'Saved once', reason: 'x', amount: '5'}, 'sample-lakeview');
assert.match(site.html(), /Saved, but the page could not refresh/);
assert.doesNotMatch(site.html(), /data-form/);
// The session ended: the error page offers Sign in and comes back here.
const expired = await boot('collections/index.html', storage, {fail: (method, path) => path === '/api/records' ? 401 : 0});
assert.match(expired.href(), /error\.html\?code=401&from=%2Fcollections/);
// The first load failed: the error page that fits.
for (const [failure, code] of [['offline', 503], [502, 503], [503, 503], [500, 500]]) {
  assert.match((await boot('index.html', storage, {fail: (method, path) => path === '/api/records' ? failure : 0})).href(), new RegExp('error\\.html\\?code=' + code + '&'), String(failure));
}

console.log('PASS: every page and project tab renders cleanly; project → JV → permits → flats → booking → receipt → agreement flows through the pages; page links and role restrictions pass.');
})().catch(error => {
  console.error(error);
  process.exit(1);
});
