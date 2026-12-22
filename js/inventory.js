// ============================================================
// INSTRUMENT INVENTORY — master list of sets and individual instruments.
//
//   * Every set and every instrument gets an internal code from the database
//     (SET-0001, INS-000123). The manufacturer's case number / engraved serial
//     are separate, optional fields.
//   * State only changes through history events (added to set, missing,
//     repair, discard ...); the database applies them. See
//     sql/migration_inventory_1.sql.
//   * Who may do what:
//       edit the master (receive, add/remove pieces, edit, void)
//                       superuser, admin, or a ticked "inventory editor"
//       log events (missing/found, ultrasonic)   any CSSD staff
//       request a discard    superuser, admin or inventory editor
//       decide a discard     a superuser who is NOT the requester
//     These are PIN prompts + audit trail, not database permissions, until
//     security stage 2.
//   * Screens are in-page (not modals) so the PIN prompt never has to stack
//     on top of another modal.
// ============================================================

const InventoryView = {
  SOURCES: ['MSC container', 'Purchased locally', 'Donated', 'Loaner', 'Existing stock'],
  NEW_SOURCES: ['MSC container', 'Purchased locally', 'Donated', 'Loaner'],
  // 'Existing stock' is stored as is; staff see it as "Already in circulation".
  _srcLabel(src) { return src === 'Existing stock' ? 'Already in circulation' : src; },
  INERT: ['Discarded', 'Voided', 'Returned to owner'],
  AWAY: ['In cleaning', 'Under inspection', 'In repair', 'At vendor', 'Missing', 'Discard pending'],

  S: { screen: 'list', tab: 'sets', setId: null, instId: null, q: '', sq: '', status: '', place: '', serial: '', rows: [], ultra: [], bundleId: null, modelId: null, popStack: [], sel: new Set() },
  D: null,

  // The page is two layers: #inv-page (lists, forms) and #inv-pop (a set or an instrument opened as a popup over the list).
  _root() {
    const v = document.getElementById('view-inventory');
    if (!v.querySelector('#inv-page')) {
      v.innerHTML = `<div id="inv-page"></div><div id="inv-pop" class="inv-pop hidden"><div class="inv-pop-panel" role="dialog" aria-modal="true"><button type="button" class="inv-pop-x" id="inv-pop-x" aria-label="Close">✕</button><div id="inv-pop-body"></div></div></div>`;
      v.querySelector('#inv-pop-x').addEventListener('click', () => this._closePop());
      v.querySelector('#inv-pop').addEventListener('mousedown', e => { if (e.target.id === 'inv-pop') this._closePop(); });
    }
    return v.querySelector('#inv-page');
  },
  _popRoot() { this._root(); return document.getElementById('inv-pop-body'); },
  _closePop() { if (this.S.pop) { this.S.sel.clear(); this.S.pop = null; this.S.popStack = []; this._syncPop(); } },
  _backPop() { const to = this.S.popStack.pop(); if (to) this._go(to, { __back: true }); else this._closePop(); },
  _syncPop() {
    this._root();
    const pop = document.getElementById('inv-pop');
    if (!this.S.pop) { pop.classList.add('hidden'); document.body.classList.remove('inv-pop-open'); return; }
    pop.classList.remove('hidden'); document.body.classList.add('inv-pop-open');
    this[{ set: '_drawSet', instrument: '_drawInstrument', bundle: '_drawBundle', model: '_drawModel' }[this.S.pop]]();
  },
  POPS: ['set', 'instrument', 'bundle', 'model'],
  _popBack(parent) {
    const t = { set: 'Back to the set', bundle: 'Back to the bundle', model: 'Back to the instrument', instrument: 'Back to the piece' }[parent];
    return t ? this._back(t, parent) : '';
  },
  _escClose: null,
  _h(s) { return UI.escapeHtml(s); },

  // ---------- loading ----------
  async render() {
    this.S.screen = 'list'; this.S.pop = null; this._syncPop();
    if (!this._escClose) {
      this._escClose = e => {
        if (e.key === 'Escape' && this.S.pop && !document.getElementById('active-modal') && App.currentView === 'inventory') this._closePop();
      };
      document.addEventListener('keydown', this._escClose);
    }
    this._root().innerHTML = `<div class="page-header"><div><div class="eyebrow">Master data</div><h1>Instrument Inventory</h1></div></div><div class="card card-pad empty-state">Loading…</div>`;
    await this._refresh();
  },

  async _refresh() {
    try {
      const [sets, instruments, models, templates, editors, requests, perms, bundles] = await Promise.all([
        DB.listInstrumentSets(), DB.listInstrumentsAll(), DB.listInstrumentModels(),
        DB.listSetTemplates(), DB.listInventoryEditors(), DB.listDiscardRequests('Pending'),
        DB.getInventoryPermissions().catch(() => ({})), DB.listInstrumentBundles()
      ]);
      this.D = { sets, instruments, models, templates, editors, requests, perms, bundles };
      this._index();
    } catch (e) {
      const notInstalled = e && (e.code === '42P01' || e.code === 'PGRST205' || /schema cache|does not exist/i.test(e.message || ''));
      this._root().innerHTML = `
        <div class="page-header"><div><div class="eyebrow">Master data</div><h1>Instrument Inventory</h1></div></div>
        <div class="card card-pad">
          <strong>${notInstalled ? 'The inventory tables are not installed yet.' : 'Could not load the inventory.'}</strong>
          <div class="hint" style="margin-top:6px;">${notInstalled
            ? 'A superuser needs to run <code>sql/migration_inventory_1.sql</code> in the Supabase SQL Editor (then reload this page).'
            : this._h(this._err(e))}</div>
          <div style="margin-top:12px;"><button class="btn btn-sm" id="inv-retry">Try again</button></div>
        </div>`;
      document.getElementById('inv-retry').addEventListener('click', () => this.render());
      return;
    }
    this._draw();
  },

  _index() {
    const D = this.D;
    D.setById = {}; D.sets.forEach(s => { D.setById[s.id] = s; });
    D.modelById = {}; D.models.forEach(m => { D.modelById[m.id] = m; });
    D.bundleById = {}; D.bundleByAsset = {}; D.bundles.forEach(b => { D.bundleById[b.id] = b; D.bundleByAsset[DB._assetKey(b.asset_serial)] = b; });
    D.instById = {}; D.bySet = {}; D.byBundle = {}; D.byModel = {};
    D.instruments.forEach(i => {
      D.instById[i.id] = i;
      if (i.current_set_id) (D.bySet[i.current_set_id] = D.bySet[i.current_set_id] || []).push(i);
      if (i.bundle_id) (D.byBundle[i.bundle_id] = D.byBundle[i.bundle_id] || []).push(i);
      (D.byModel[i.model_id] = D.byModel[i.model_id] || []).push(i);
    });
    D.tplBySet = {}; D.templates.forEach(t => { (D.tplBySet[t.set_id] = D.tplBySet[t.set_id] || []).push(t); });
  },

  _active(i) { return !this.INERT.includes(i.status); },
  _name(i) { return (i.instrument_models && i.instrument_models.name) || (this.D.modelById[i.model_id] || {}).name || '(unknown)'; },
  _code(i) { return (i.instrument_models && i.instrument_models.catalog_code) || (this.D.modelById[i.model_id] || {}).catalog_code || ''; },
  _where(i) {
    if (i.current_set_id) { const s = this.D.setById[i.current_set_id]; return s ? `${s.set_code} · ${s.name}` : 'In a set'; }
    return this._placeText(i);
  },
  _statusBadge(st) {
    const cls = st === 'In service' ? 'badge-pass' : (['Missing', 'Discard pending'].includes(st) ? 'badge-fail' : (this.INERT.includes(st) ? 'badge-neutral' : 'badge-open'));
    return `<span class="badge ${cls}">${this._h(st)}</span>`;
  },
  _asset(i) { const b = i.bundle_id && this.D.bundleById[i.bundle_id]; return b ? b.asset_serial : ''; },
  // Where a group of pieces is right now (active pieces only).
  _breakdown(list) {
    const act = list.filter(i => this._active(i));
    return {
      total: act.length, sets: act.filter(i => i.current_set_id).length,
      spare: act.filter(i => !i.current_set_id && i.loose_kind === 'Spare pouched').length,
      loose: act.filter(i => !i.current_set_id && i.loose_kind !== 'Spare pouched').length,
      away: act.filter(i => this.AWAY.includes(i.status)).length
    };
  },
  _breakdownText(b) {
    const parts = [];
    if (b.sets) parts.push(`${b.sets} in sets`); if (b.spare) parts.push(`${b.spare} spare pouch${b.spare === 1 ? '' : 'es'}`);
    if (b.loose) parts.push(`${b.loose} unsterile`); if (b.away) parts.push(`${b.away} away`);
    return parts.join(' · ') || 'none active';
  },
  // All the numbers on one piece: engraved (or sealed / none), etched, and the CURE asset serial of its bundle.
  _numbers(i) {
    const a = this._asset(i);
    return `${this._serialText(i)}${i.etched_serial ? `<div class="hint">etched ${this._h(i.etched_serial)}</div>` : ''}${a ? `<div class="hint">CURE ${this._h(a)}</div>` : ''}`;
  },
  _serialMatch(i, sq) {
    return [i.manufacturer_serial, i.etched_serial, this._asset(i), i.internal_code].filter(Boolean).join(' ').toLowerCase().includes(sq);
  },
  _serialText(i) {
    if (i.manufacturer_serial) return this._h(i.manufacturer_serial);
    return i.serial_unread ? '<span class="badge badge-open">sealed · to be read</span>' : '<span class="hint">no serial</span>';
  },

  // ---------- permissions ----------
  // What each action needs, and what a superuser can change in Admin > Inventory privileges.
  // Levels: 'anyone' (any CSSD staff member), 'editor' (superuser, admin or a ticked Inventory editor),
  // 'superuser'. Superusers can always do everything. Deciding a discard is always a different superuser.
  ACTIONS: {
    receive_set:        { label: 'Receive a new set', def: 'editor' },
    add_pieces:         { label: 'Add pieces to a set', def: 'editor' },
    manage_sets:        { label: 'Edit a set (details, standard list, retire)', def: 'editor' },
    receive_instrument: { label: 'Receive a single instrument', def: 'anyone' },
    replace:            { label: 'Replace a piece in a set', def: 'anyone' },
    take_out:           { label: 'Take a piece out of a set', def: 'anyone' },
    move_piece:         { label: 'Move a piece to another set, or put a spare piece into a set', def: 'anyone' },
    edit_instrument:    { label: 'Edit an instrument (serial, notes)', def: 'anyone' },
    change_label:       { label: 'Change the storage label (spare pouch / unsterile storage)', def: 'anyone' },
    request_discard:    { label: 'Mark damaged, can\'t be repaired (request a discard)', def: 'anyone' },
    void:               { label: 'Void an entry made in error', def: 'editor' },
    return_owner:       { label: 'Mark a loaner as returned to its owner', def: 'editor' }
  },
  _level(action) {
    const a = this.ACTIONS[action]; if (!a) return 'anyone';
    const v = ((this.D && this.D.perms) || {})[action];
    return ['anyone', 'editor', 'superuser'].includes(v) ? v : a.def;
  },
  _isEditorPerson(s) { return !!s && (s.role === 'superuser' || s.role === 'admin' || this.D.editors.includes(s.id)); },
  // An inventory encoder is a data-entry account: it can only reach this module, and only these actions
  // (unless a superuser sets one of them to "Superusers only" in Admin).
  ENCODER_ACTIONS: ['receive_set', 'receive_instrument', 'add_pieces', 'edit_instrument', 'change_label'],
  _canDo(action, s) {
    if (!s || s.role === 'department') return false;
    if (s.role === 'superuser') return true;
    if (s.role === 'inventory_encoder') return this.ENCODER_ACTIONS.includes(action) && this._level(action) !== 'superuser';
    if (action === 'any') return true;
    const lv = this._level(action);
    return lv === 'anyone' ? true : (lv === 'editor' ? this._isEditorPerson(s) : false);
  },
  _meCan(action) { return this._canDo(action, Auth.currentStaff); },
  _canEdit(s) { return this._isEditorPerson(s); },
  _meCanEdit() { return this._canEdit(Auth.currentStaff); },
  _confirmFor(action, label) {
    const acts = Array.isArray(action) ? action : [action], rank = { anyone: 0, editor: 1, superuser: 2 };
    const lv = acts.map(a => a === 'any' ? 'anyone' : this._level(a)).sort((x, y) => rank[y] - rank[x])[0] || 'anyone';
    return IdentityConfirm.confirm(label, {
      includeEncoders: true,   // encoders may confirm the data-entry actions of this module (see ENCODER_ACTIONS)
      filter: s => acts.every(a => this._canDo(a, s)),
      hint: lv === 'anyone' ? 'Any CSSD staff PIN works. It is recorded under the name you pick.'
        : (lv === 'editor' ? 'A superuser, admin or inventory editor PIN is needed. It is recorded under the name you pick.' : 'A superuser PIN is needed. It is recorded under the name you pick.'),
      emptyMessage: 'No account is allowed to confirm this action'
    });
  },

  // ---------- where an instrument is kept (the label) ----------
  PLACE_LABEL: { set: 'In a set', 'Spare pouched': 'Spare (individual pouch)', Loose: 'Unsterile storage' },
  PLACE_KINDS: [['Spare pouched', 'Spare (individual pouch)'], ['Loose', 'Unsterile storage']],
  _placeKey(i) {
    if (i.current_set_id) return 'set';
    if (!this._active(i)) return null;
    return i.loose_kind === 'Spare pouched' ? 'Spare pouched' : (i.loose_kind === 'Loose' ? 'Loose' : 'none');
  },
  _placeText(i) { const k = this._placeKey(i); return k === null ? '—' : (k === 'none' ? 'Not labelled' : this.PLACE_LABEL[k]); },
  _placeBadge(i) {
    const k = this._placeKey(i); if (k === null) return '';
    const cls = k === 'set' ? 'badge-neutral' : (k === 'Spare pouched' ? 'badge-pass' : 'badge-open');
    return `<span class="badge ${cls}">${this._h(this._placeText(i))}</span>`;
  },
  _meIsSuper() { return Auth.currentStaff && Auth.currentStaff.role === 'superuser'; },
  _confirmEditor(label) { return this._confirmFor('manage_sets', label); },
  _confirmAny(label) { return this._confirmFor('any', label); },

  _err(e) {
    if (!e) return 'Something went wrong';
    const msg = String(e.message || e);
    const blob = msg + ' ' + (e.details || '');
    if (!e.code && /fetch|network/i.test(blob)) return 'No connection. Inventory changes need an internet connection.';
    if (e.code === '23505') {
      if (/model_serial/.test(blob)) return 'That serial number is already recorded for this instrument type.';
      if (/discard_one_pending/.test(blob)) return 'A discard request is already waiting for this instrument.';
      return 'That already exists (duplicate).';
    }
    return msg;
  },

  async _run(btn, label, fn, okMsg, opts) {
    opts = opts || {};
    const who = await this._confirmFor(opts.action || (opts.anyone ? 'any' : 'manage_sets'), label);
    if (!who) return false;
    try {
      if (btn) btn.disabled = true;
      await fn(who);
      UI.toast(okMsg);
      if (opts.noRefresh !== true) await this._refresh();
      return true;
    } catch (e) {
      UI.toast(this._err(e), true);
      if (btn) btn.disabled = false;
      return false;
    }
  },

  _go(screen, patch) {
    if (this.POPS.includes(screen)) {
      // A set, a piece, a bundle or an instrument type opens as a popup over the list, so there is only ever one place to be.
      const from = this.S.pop;
      if (!from) this.S.popStack = [];
      else if (from !== screen && !(patch && patch.__back)) this.S.popStack.push(from);   // so "Back" returns where you came from
      if (patch) { patch = Object.assign({}, patch); delete patch.__back; }
      Object.assign(this.S, patch || {});
      const needPage = this.S.screen !== 'list';
      this.S.screen = 'list'; this.S.pop = screen;
      if (needPage) this._draw(); else this._syncPop();
      const body = document.getElementById('inv-pop-body'); if (body && body.parentElement) body.parentElement.scrollTop = 0;
      return;
    }
    Object.assign(this.S, { screen, pop: null, popStack: [] }, patch || {});
    this._draw();
    this._root().scrollIntoView({ block: 'start' });
  },

  _draw() {
    const fn = {
      list: '_drawList', 'receive-set': '_drawReceiveSet',
      'add-pieces': '_drawAddPieces', 'receive-inst': '_drawReceiveInstrument', 'receive-many': '_drawReceiveMany', ultrasonic: '_drawUltrasonic', discards: '_drawDiscards'
    }[this.S.screen];
    this[fn]();
    this._syncPop();
  },

  _header(title, desc, extra) {
    return `<div class="page-header"><div><div class="eyebrow">Master data</div><h1>${this._h(title)}</h1>${desc ? `<div class="desc">${desc}</div>` : ''}</div>${extra || ''}</div>`;
  },
  _back(label, screen, patch) {
    return `<button class="btn btn-sm" data-back="${screen}" style="margin-bottom:12px;">← ${this._h(label)}</button>`;
  },
  _wireBack(patch, root) {
    const b = (root || this._root()).querySelector('[data-back]');
    if (root && root.id === 'inv-pop-body') { if (b) b.addEventListener('click', () => this._backPop()); return; }
    if (b) b.addEventListener('click', () => this._go(b.dataset.back, patch));
  },

  // ---------- LIST ----------
  _stats() {
    const D = this.D, act = D.instruments.filter(i => this._active(i));
    let short = 0;
    D.sets.filter(s => s.status !== 'Retired').forEach(s => {
      const have = {}; (D.bySet[s.id] || []).forEach(i => { have[i.model_id] = (have[i.model_id] || 0) + 1; });
      (D.tplBySet[s.id] || []).forEach(t => { short += Math.max(0, t.qty_expected - (have[t.model_id] || 0)); });
    });
    return {
      sets: D.sets.filter(s => s.status !== 'Retired').length,
      inSets: act.filter(i => i.current_set_id).length,
      loose: act.filter(i => !i.current_set_id).length,
      spare: act.filter(i => !i.current_set_id && i.loose_kind === 'Spare pouched').length,
      unsterile: act.filter(i => !i.current_set_id && i.loose_kind !== 'Spare pouched').length,
      unread: act.filter(i => !i.manufacturer_serial && i.serial_unread).length,
      short,
      away: act.filter(i => this.AWAY.includes(i.status)).length
    };
  },

  _drawList() {
    const D = this.D, st = this._stats(), edit = this._meCanEdit(), S = this.S;
    const pending = D.requests.length;
    this._root().innerHTML = `
      ${this._header('Instrument Inventory', 'Every set and every instrument, with its own code, serial, status and history.')}
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px;">
        ${this._meCan('receive_set') ? `<button class="btn btn-primary" id="inv-recv-set">Receive a set</button>` : ''}${this._meCan('receive_instrument') || this._meCan('add_pieces') ? `<button class="btn" id="inv-recv-many">Receive instruments</button>` : ''}
        ${this._meCan('any') ? `<button class="btn" id="inv-ultra">Log an ultrasonic load</button>` : ''}
        ${pending && this._meCan('any') ? `<button class="btn btn-danger" id="inv-discards">Discard requests <span class="count">${pending}</span></button>` : ''}
      </div>
      <div class="kpi-grid">
        <div class="card kpi-card"><div class="label">Sets</div><div class="value">${st.sets}</div><div class="sub">${st.inSets} pieces in sets</div></div>
        <div class="card kpi-card"><div class="label">Not in a set</div><div class="value">${st.loose}</div><div class="sub">${st.spare} spare pouches · ${st.unsterile} unsterile storage</div></div>
        <div class="card kpi-card"><div class="label">Serial to be read</div><div class="value">${st.unread}</div><div class="sub">sealed pieces, read when next opened</div></div>
        <div class="card kpi-card"><div class="label">Short of standard</div><div class="value">${st.short}</div><div class="sub">pieces missing from set lists</div></div>
        <div class="card kpi-card"><div class="label">Away or unavailable</div><div class="value">${st.away}</div><div class="sub">in cleaning, repair, vendor, missing</div></div>
      </div>
      <div class="radio-row" id="inv-tabs" style="margin-bottom:12px;">
        <button class="radio-chip ${S.tab === 'sets' ? 'active-good' : ''}" data-tab="sets">Sets</button>
        <button class="radio-chip ${S.tab === 'catalog' ? 'active-good' : ''}" data-tab="catalog">Instrument catalog</button>
        <button class="radio-chip ${S.tab === 'instruments' ? 'active-good' : ''}" data-tab="instruments">All pieces</button>
      </div>
      <div class="card card-pad" style="margin-bottom:14px;display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;">
        <div class="field" style="flex:2;min-width:200px;margin-bottom:0;"><label>${S.tab === 'sets' ? 'Set' : 'Instrument'} name</label>
          <input type="text" id="inv-q" value="${this._h(S.q)}" placeholder="${S.tab === 'sets' ? 'Set code, name, case number or an instrument in it…' : (S.tab === 'catalog' ? 'Instrument name or catalog code…' : 'INS code, name, catalog code or set…')}"></div>
        <div class="field" style="flex:2;min-width:200px;margin-bottom:0;"><label>Serial number</label>
          <input type="text" id="inv-sq" value="${this._h(S.sq)}" placeholder="CURE asset, engraved or etched number…"></div>
        ${S.tab === 'instruments' ? `<div class="field" style="margin-bottom:0;"><label>Status</label><select id="inv-status"><option value="">All</option>${['In service', 'In cleaning', 'Under inspection', 'In repair', 'At vendor', 'Missing', 'Discard pending', 'Discarded', 'Voided', 'Returned to owner'].map(x => `<option ${S.status === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
          <div class="field" style="margin-bottom:0;"><label>Storage label</label><select id="inv-place"><option value="">All</option><option value="set" ${S.place === 'set' ? 'selected' : ''}>In a set</option><option value="Spare pouched" ${S.place === 'Spare pouched' ? 'selected' : ''}>Spare (individual pouch)</option><option value="Loose" ${S.place === 'Loose' ? 'selected' : ''}>Unsterile storage</option></select></div>
          <div class="field" style="margin-bottom:0;"><label>Serial</label><select id="inv-serial"><option value="">All</option><option value="unread" ${S.serial === 'unread' ? 'selected' : ''}>Sealed, to be read</option></select></div>` : ''}
      </div>
      <div id="inv-table"></div>`;
    const root = this._root();
    root.querySelectorAll('#inv-tabs [data-tab]').forEach(b => b.addEventListener('click', () => { S.tab = b.dataset.tab; S.sel.clear(); S.q = ''; S.sq = ''; S.status = ''; S.place = ''; S.serial = ''; this._drawList(); }));
    const q = root.querySelector('#inv-q'), sq = root.querySelector('#inv-sq');
    q.addEventListener('input', () => { S.q = q.value; this._drawTable(); });
    sq.addEventListener('input', () => { S.sq = sq.value; this._drawTable(); });
    const stSel = root.querySelector('#inv-status');
    if (stSel) stSel.addEventListener('change', () => { S.status = stSel.value; this._drawTable(); });
    const srSel = root.querySelector('#inv-serial');
    if (srSel) srSel.addEventListener('change', () => { S.serial = srSel.value; this._drawTable(); });
    const plSel = root.querySelector('#inv-place');
    if (plSel) plSel.addEventListener('change', () => { S.place = plSel.value; this._drawTable(); });
    const on = (id, fn) => { const el = root.querySelector('#' + id); if (el) el.addEventListener('click', fn); };
    on('inv-recv-set', () => { S.rows = [this._blankRow()]; this._go('receive-set'); });
    on('inv-recv-many', () => { S.rows = [this._blankRow()]; this._go('receive-many'); });
    on('inv-ultra', () => { S.ultra = []; this._go('ultrasonic'); });
    on('inv-discards', () => this._go('discards'));
    this._drawTable();
  },

  _drawTable() {
    const D = this.D, S = this.S, q = S.q.trim().toLowerCase(), sq = S.sq.trim().toLowerCase(), el = document.getElementById('inv-table');
    if (!el) return;
    if (S.tab === 'sets') {
      let hits = {};
      const rows = D.sets.filter(s => {
        const mem = D.bySet[s.id] || [];
        if (q) {
          const names = mem.map(i => this._name(i)).join(' ');
          if (![s.set_code, s.name, s.manufacturer_case_number, s.specialty, names].join(' ').toLowerCase().includes(q)) return false;
        }
        if (sq) { const m = mem.filter(i => this._serialMatch(i, sq)); if (!m.length) return false; hits[s.id] = m; }
        return true;
      });
      el.innerHTML = rows.length ? `<div class="table-wrap"><table>
        <thead><tr><th>Code</th><th>Set</th><th>Case no.</th><th>Pieces</th><th>Status</th><th>Source</th></tr></thead>
        <tbody>${rows.map(s => {
          const have = (D.bySet[s.id] || []).length;
          const exp = (D.tplBySet[s.id] || []).reduce((a, t) => a + t.qty_expected, 0);
          const diff = exp ? have - exp : 0;
          return `<tr data-set="${s.id}" style="cursor:pointer;"><td><strong>${this._h(s.set_code)}</strong></td>
            <td>${this._h(s.name)}${hits[s.id] ? `<div class="hint">${hits[s.id].slice(0, 3).map(i => `${this._h(i.internal_code)} ${this._h(this._name(i))}`).join(' · ')}</div>` : ''}</td>
            <td>${this._h(s.manufacturer_case_number) || '<span class="hint">—</span>'}</td>
            <td>${have}${exp ? ` <span class="hint">of ${exp}</span>` : ''}${diff < 0 ? ` <span class="badge badge-fail">${diff}</span>` : (diff > 0 ? ` <span class="badge badge-open">+${diff}</span>` : '')}</td>
            <td>${s.status === 'Active' ? '<span class="badge badge-pass">Active</span>' : `<span class="badge badge-neutral">${this._h(s.status)}</span>`}</td>
            <td>${this._h(this._srcLabel(s.source))}</td></tr>`;
        }).join('')}</tbody></table></div>` : `<div class="card card-pad empty-state">${D.sets.length ? 'No set matches that search.' : 'No sets yet.'}</div>`;
      el.querySelectorAll('[data-set]').forEach(tr => tr.addEventListener('click', () => this._go('set', { setId: tr.dataset.set })));
    } else if (S.tab === 'catalog') {
      // The master catalog: one row per instrument name, with where all its pieces are right now.
      const rows = D.models.filter(m => (D.byModel[m.id] || []).length).filter(m => {
        if (q && ![m.name, m.catalog_code].join(' ').toLowerCase().includes(q)) return false;
        if (sq && !(D.byModel[m.id] || []).some(i => this._serialMatch(i, sq))) return false;
        return true;
      }).map(m => {
        const list = D.byModel[m.id], b = this._breakdown(list);
        return { m, b, bundles: new Set(list.filter(i => this._active(i) && i.bundle_id).map(i => i.bundle_id)).size,
          noAsset: list.filter(i => this._active(i) && !i.bundle_id).length, match: sq ? list.filter(i => this._serialMatch(i, sq)) : [] };
      }).filter(r => r.b.total || !(sq || q)).sort((a, c) => a.m.name.localeCompare(c.m.name));
      const LIMIT = 300;
      el.innerHTML = rows.length ? `<div class="table-wrap"><table>
        <thead><tr><th>Instrument</th><th>Pieces</th><th>Bundles</th><th>In sets</th><th>Spare pouches</th><th>Unsterile</th><th>Away</th></tr></thead>
        <tbody>${rows.slice(0, LIMIT).map(r => `<tr data-model="${r.m.id}" style="cursor:pointer;"><td><strong>${this._h(r.m.name)}</strong>${r.m.catalog_code ? ` <span class="hint">${this._h(r.m.catalog_code)}</span>` : ''}
          ${r.match.length ? `<div class="hint">${r.match.slice(0, 3).map(i => `${this._h(i.internal_code)}${this._asset(i) ? ' · CURE ' + this._h(this._asset(i)) : ''}${i.manufacturer_serial ? ' · engraved ' + this._h(i.manufacturer_serial) : ''}${i.etched_serial ? ' · etched ' + this._h(i.etched_serial) : ''}`).join(' | ')}${r.match.length > 3 ? ` | +${r.match.length - 3} more` : ''}</div>` : ''}</td>
          <td><strong>${r.b.total}</strong></td>
          <td>${r.bundles}${r.noAsset ? ` <span class="hint">+ ${r.noAsset} with no asset no.</span>` : ''}</td>
          <td>${r.b.sets}</td><td>${r.b.spare}</td><td>${r.b.loose}</td><td>${r.b.away ? `<span class="badge badge-open">${r.b.away}</span>` : 0}</td></tr>`).join('')}</tbody></table></div>
        ${rows.length > LIMIT ? `<div class="hint" style="margin-top:8px;">Showing the first ${LIMIT} of ${rows.length}. Narrow the search to see the rest.</div>` : ''}`
        : `<div class="card card-pad empty-state">${D.instruments.length ? 'No instrument matches.' : 'No instruments yet. Use Receive instruments to enter the first ones.'}</div>`;
      el.querySelectorAll('[data-model]').forEach(tr => tr.addEventListener('click', () => this._go('model', { modelId: tr.dataset.model, instId: null })));
    } else {
      const LIMIT = 300;
      const all = D.instruments.filter(i => {
        if (S.status && i.status !== S.status) return false;
        if (S.place && this._placeKey(i) !== S.place) return false;
        if (S.serial === 'unread' && !(i.serial_unread && !i.manufacturer_serial)) return false;
        if (sq && !this._serialMatch(i, sq)) return false;
        if (!q) return true;
        return [i.internal_code, this._name(i), this._code(i), this._where(i)].join(' ').toLowerCase().includes(q);
      });
      const rows = all.slice(0, LIMIT);
      el.innerHTML = rows.length ? `<div class="table-wrap"><table>
        <thead><tr>${this._selTh()}<th>Code</th><th>Instrument</th><th>Serial numbers</th><th>Where</th><th>Status</th><th>Cycles</th></tr></thead>
        <tbody>${rows.map(i => `<tr data-inst="${i.id}" style="cursor:pointer;">${this._selTd(i)}<td><strong>${this._h(i.internal_code)}</strong></td>
          <td>${this._h(this._name(i))}${this._code(i) ? ` <span class="hint">${this._h(this._code(i))}</span>` : ''}</td>
          <td>${this._numbers(i)}</td><td>${this._placeBadge(i)}${i.current_set_id ? ' <span class="hint">' + this._h(this._where(i)) + '</span>' : ''}</td><td>${this._statusBadge(i.status)}</td><td>${i.cycle_count}</td></tr>`).join('')}</tbody></table></div>
        ${all.length > LIMIT ? `<div class="hint" style="margin-top:8px;">Showing the first ${LIMIT} of ${all.length}. Narrow the search to see the rest.</div>` : ''}<div id="inv-selbar"></div>`
        : `<div class="card card-pad empty-state">${D.instruments.length ? 'No instrument matches.' : 'No instruments yet.'}</div>`;
      el.querySelectorAll('[data-inst]').forEach(tr => tr.addEventListener('click', () => this._go('instrument', { instId: tr.dataset.inst })));
      this._wireSel(el, rows.map(i => i.id), all.map(i => i.id));
    }
  },

  // ---------- INSTRUMENT TYPE (one catalog entry: all its bundles and pieces) ----------
  _drawModel() {
    const D = this.D, m = D.modelById[this.S.modelId];
    if (!m) { this._go('list'); return; }
    const list = D.byModel[m.id] || [], b = this._breakdown(list), sq = this.S.sq.trim().toLowerCase();
    const bundles = D.bundles.filter(x => x.model_id === m.id);
    const noAsset = list.filter(i => !i.bundle_id && this._active(i));
    const shown = (sq ? list.filter(i => this._serialMatch(i, sq)) : list).slice(0, 250);
    this._popRoot().innerHTML = `
      ${this._popBack(this.S.popStack[this.S.popStack.length - 1])}
      ${this._header(m.name, m.catalog_code ? `<span class="badge badge-neutral">${this._h(m.catalog_code)}</span>` : 'Instrument catalog entry')}
      <div class="inv-sum">
        <div class="kpi-grid" style="margin-bottom:0;">
          <div class="card kpi-card"><div class="label">Pieces</div><div class="value">${b.total}</div><div class="sub">${this._h(this._breakdownText(b))}</div></div>
          <div class="card kpi-card"><div class="label">Bundles</div><div class="value">${bundles.length}</div><div class="sub">${noAsset.length ? `${noAsset.length} piece${noAsset.length === 1 ? '' : 's'} with no CURE asset number` : 'every piece has an asset number'}</div></div>
        </div>
        ${this._meCan('receive_instrument') ? `<div style="margin-top:12px;"><button class="btn btn-sm" id="md-more">Receive more of this instrument</button></div>` : ''}
      </div>
      <div class="section-title">Bundles <span class="count">${bundles.length}</span></div>
      ${bundles.length ? `<div class="table-wrap"><table><thead><tr><th>CURE asset serial</th><th>Pieces</th><th>In sets</th><th>Spare pouches</th><th>Unsterile</th><th>Away</th><th>Source</th></tr></thead><tbody>
        ${bundles.map(x => { const bb = this._breakdown(D.byBundle[x.id] || []); return `<tr data-bundle="${x.id}" style="cursor:pointer;"><td><strong>${this._h(x.asset_serial)}</strong></td>
          <td>${bb.total}${x.pieces_expected ? ` <span class="hint">of ${x.pieces_expected}</span>` : ''}</td><td>${bb.sets}</td><td>${bb.spare}</td><td>${bb.loose}</td><td>${bb.away || 0}</td>
          <td>${this._h(this._srcLabel(x.source) || '—')}</td></tr>`; }).join('')}</tbody></table></div>`
        : '<div class="card card-pad hint">No bundles recorded yet. Enter the CURE asset serial when receiving to group pieces into a bundle.</div>'}
      <div class="section-title">Pieces ${sq ? `<span class="hint">matching "${this._h(this.S.sq)}"</span>` : ''} <span class="count">${shown.length}${list.length > shown.length && !sq ? ` of ${list.length}` : ''}</span></div>
      ${shown.length ? `<div class="table-wrap"><table><thead><tr>${this._selTh()}<th>Code</th><th>Serial numbers</th><th>Where</th><th>Status</th></tr></thead><tbody>
        ${shown.map(i => `<tr data-inst="${i.id}" style="cursor:pointer;">${this._selTd(i)}<td><strong>${this._h(i.internal_code)}</strong></td><td>${this._numbers(i)}</td>
          <td>${this._placeBadge(i)}${i.current_set_id ? ' <span class="hint">' + this._h(this._where(i)) + '</span>' : ''}</td><td>${this._statusBadge(i.status)}</td></tr>`).join('')}</tbody></table></div><div id="inv-selbar"></div>`
        : '<div class="card card-pad empty-state">No piece matches that serial number.</div>'}`;
    const root = this._popRoot();
    this._wireSel(root, shown.map(i => i.id), (sq ? list.filter(i => this._serialMatch(i, sq)) : list).map(i => i.id));
    this._wireBack(null, root);
    root.querySelectorAll('[data-bundle]').forEach(tr => tr.addEventListener('click', () => this._go('bundle', { bundleId: tr.dataset.bundle })));
    root.querySelectorAll('[data-inst]').forEach(tr => tr.addEventListener('click', () => this._go('instrument', { instId: tr.dataset.inst })));
    const more = root.querySelector('#md-more');
    if (more) more.addEventListener('click', () => { this.S.rows = [Object.assign(this._blankRow(), { name: m.name, code: m.catalog_code || '' })]; this._go('receive-many'); });
  },

  // ---------- BUNDLE (one CURE asset serial: how many pieces, and where each one is) ----------
  _drawBundle() {
    const D = this.D, bd = D.bundleById[this.S.bundleId];
    if (!bd) { this._go('list'); return; }
    const m = D.modelById[bd.model_id] || {}, list = D.byBundle[bd.id] || [], b = this._breakdown(list);
    const inSets = {}; list.filter(i => this._active(i) && i.current_set_id).forEach(i => { inSets[i.current_set_id] = (inSets[i.current_set_id] || 0) + 1; });
    const gone = list.length - b.total, notIn = bd.pieces_expected && list.length < bd.pieces_expected ? bd.pieces_expected - list.length : 0;
    this._popRoot().innerHTML = `
      ${this._popBack(this.S.popStack[this.S.popStack.length - 1])}
      ${this._header('CURE asset ' + bd.asset_serial, `${this._h(m.name || '')}${m.catalog_code ? ` <span class="badge badge-neutral">${this._h(m.catalog_code)}</span>` : ''}`)}
      <div class="inv-sum">
        <div class="kpi-grid" style="margin-bottom:12px;">
          <div class="card kpi-card"><div class="label">Pieces in this bundle</div><div class="value">${b.total}</div><div class="sub">${bd.pieces_expected ? `of ${bd.pieces_expected} received` : 'active now'}${gone ? ` · ${gone} no longer active` : ''}</div></div>
          <div class="card kpi-card"><div class="label">In sets</div><div class="value">${b.sets}</div><div class="sub">${Object.keys(inSets).map(id => `${this._h((D.setById[id] || {}).name || 'a set')} ×${inSets[id]}`).join(', ') || 'none'}</div></div>
          <div class="card kpi-card"><div class="label">Spare pouches</div><div class="value">${b.spare}</div><div class="sub">individually pouched</div></div>
          <div class="card kpi-card"><div class="label">Unsterile storage</div><div class="value">${b.loose}</div><div class="sub">${b.away ? `${b.away} away or unavailable` : 'not in a set'}</div></div>
        </div>
        ${notIn ? `<div class="hint" style="margin-bottom:10px;">${notIn} of the ${bd.pieces_expected} pieces have not been entered yet.</div>` : ''}
        <div class="form-grid">
          <div><div class="hint">Source</div>${this._h(this._srcLabel(bd.source) || '—')}${bd.source_note ? ' · ' + this._h(bd.source_note) : ''}</div>
          <div><div class="hint">Received</div>${bd.received_on ? UI.fmtDate(bd.received_on) : (bd.source === 'Existing stock' ? 'Not recorded (already in circulation)' : 'not recorded')}</div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;">
          ${this._meCan('receive_instrument') ? `<button class="btn btn-sm" id="bd-more">Add more pieces to this bundle</button>` : ''}
          ${m.id ? `<button class="btn btn-sm" id="bd-model">See every bundle of this instrument</button>` : ''}
        </div>
      </div>
      <div class="section-title">Pieces <span class="count">${Math.min(list.length, 250)}${list.length > 250 ? ` of ${list.length}` : ''}</span></div>
      ${list.length ? `<div class="table-wrap"><table><thead><tr>${this._selTh()}<th>Code</th><th>Engraved</th><th>Etched</th><th>Where</th><th>Status</th></tr></thead><tbody>
        ${list.slice(0, 250).map(i => `<tr data-inst="${i.id}" style="cursor:pointer;">${this._selTd(i)}<td><strong>${this._h(i.internal_code)}</strong></td><td>${this._serialText(i)}</td>
          <td>${i.etched_serial ? this._h(i.etched_serial) : '<span class="hint">—</span>'}</td>
          <td>${this._placeBadge(i)}${i.current_set_id ? ' <span class="hint">' + this._h(this._where(i)) + '</span>' : ''}</td><td>${this._statusBadge(i.status)}</td></tr>`).join('')}</tbody></table></div><div id="inv-selbar"></div>`
        : '<div class="card card-pad empty-state">No pieces in this bundle.</div>'}`;
    const root = this._popRoot();
    this._wireSel(root, list.slice(0, 250).map(i => i.id), list.map(i => i.id));
    this._wireBack(null, root);
    root.querySelectorAll('[data-inst]').forEach(tr => tr.addEventListener('click', () => this._go('instrument', { instId: tr.dataset.inst })));
    const more = root.querySelector('#bd-more');
    if (more) more.addEventListener('click', () => { this.S.rows = [Object.assign(this._blankRow(), { asset: bd.asset_serial, name: m.name || '', code: m.catalog_code || '' })]; this._go('receive-many'); });
    const mb = root.querySelector('#bd-model');
    if (mb) mb.addEventListener('click', () => this._go('model', { modelId: m.id }));
  },

  // ---------- history text ----------
  _setLabel(id) { const s = this.D.setById[id]; return s ? `${s.set_code} (${s.name})` : 'a set'; },
  _evText(e) {
    const d = e.details || {}, note = e.note ? ` — ${e.note}` : '';
    switch (e.event_type) {
      case 'received': return d.source === 'Existing stock'
        ? `Entered into the system · already in circulation${note}`
        : `Received${d.source ? ' · ' + d.source : ''}${d.received_on ? ' · ' + UI.fmtDate(d.received_on) : ''}${note}`;
      case 'added_to_set': return `Added to ${this._setLabel(e.to_set_id)} (${e.add_reason || 'added'})${note}`;
      case 'removed_from_set': return `Taken out of ${e.set_id ? this._setLabel(e.set_id) : 'its set'}${note}`;
      case 'status_change': return `Status changed to ${e.to_status}${note}`;
      case 'ultrasonic': return `Ultrasonic cleaning${d.load ? ' · ' + d.load : ''}`;
      case 'repair_out': return `Sent out for repair/sharpening${e.to_status === 'At vendor' ? ' (outside vendor)' : ''}${note}`;
      case 'repair_in': return `Back from repair/sharpening${note}`;
      case 'maint_out': return `Sent out for ${d.action ? d.action.replace(/^For /, '').toLowerCase() : 'maintenance'}${note}`;
      case 'maint_in': return `Back from ${d.action ? d.action.replace(/^For /, '').toLowerCase() : 'maintenance'}${note}`;
      case 'missing': return `Reported missing${note}`;
      case 'found': return `Found${note}`;
      case 'cycle': return 'Went through a sterilization cycle';
      case 'count_check': return `Count check${note}`;
      case 'discard_requested': return `Discard requested${note}`;
      case 'discard_approved': return `Discard approved${note}`;
      case 'discard_rejected': return `Discard rejected${note}`;
      case 'voided': return `Entry voided (entered in error)${note}`;
      case 'returned_to_owner': return `Returned to its owner${note}`;
      case 'edited': return 'Details edited' + (d.to ? ': ' + Object.keys(d.to).map(k => {
        if (k === 'bundle_id') { const a = id => (this.D.bundleById[id] || {}).asset_serial || '—'; return `CURE asset ${d.from && d.from[k] ? a(d.from[k]) : '—'} → ${d.to[k] ? a(d.to[k]) : '—'}`; }
        return `${k.replace(/_/g, ' ')} ${d.from && d.from[k] != null ? d.from[k] : '—'} → ${d.to[k] == null ? '—' : d.to[k]}`;
      }).join('; ') : '');
      default: return e.event_type;
    }
  },
  _historyHtml(events) {
    if (!events.length) return '<div class="hint">No history yet.</div>';
    return events.map((e, i) => `
      <div style="padding:9px 0;${i ? 'border-top:1px solid var(--line);' : ''}">
        <div style="display:flex;justify-content:space-between;gap:4px 12px;flex-wrap:wrap;">
          <span>${this._h(this._evText(e))}</span><span class="hint">${this._h(e.actor_name)} · ${UI.fmtDateTime(e.created_at)}</span>
        </div>
      </div>`).join('');
  },
  async _loadHistory(target, query) {
    const el = document.getElementById(target);
    try { el.innerHTML = this._historyHtml(await DB.listInstrumentEvents(query)); }
    catch (e) { el.innerHTML = `<div class="hint">Could not load history (${this._h(this._err(e))}).</div>`; }
  },

  // ---------- SET DETAIL ----------
  _drawSet() {
    const D = this.D, set = D.setById[this.S.setId], canAdd = this._meCan('add_pieces'), canManage = this._meCan('manage_sets');
    if (!set) { this._go('list'); return; }
    const members = (D.bySet[set.id] || []).slice().sort((a, b) => this._name(a).localeCompare(this._name(b)));
    const have = {}; members.forEach(i => { have[i.model_id] = (have[i.model_id] || 0) + 1; });
    const tpl = D.tplBySet[set.id] || [];
    const tplIds = new Set(tpl.map(t => t.model_id));
    const std = tpl.map(t => ({ model: D.modelById[t.model_id], exp: t.qty_expected, got: have[t.model_id] || 0 }))
      .concat(Object.keys(have).filter(m => !tplIds.has(m)).map(m => ({ model: D.modelById[m], exp: 0, got: have[m] })))
      .sort((a, b) => ((a.model || {}).name || '').localeCompare((b.model || {}).name || ''));
    const issues = std.filter(r => r.exp !== r.got);
    this._popRoot().innerHTML = `
      ${this._header(set.name, `<span class="badge badge-neutral">${this._h(set.set_code)}</span> ${set.status !== 'Active' ? `<span class="badge badge-neutral">${this._h(set.status)}</span>` : ''}`)}
      <div class="card card-pad" style="margin-bottom:16px;">
        <div class="form-grid">
          <div><div class="hint">Manufacturer case number</div>${this._h(set.manufacturer_case_number) || '—'}</div>
          <div><div class="hint">Specialty</div>${this._h(set.specialty) || '—'}</div>
          <div><div class="hint">Source</div>${this._h(this._srcLabel(set.source))}${set.source_note ? ' · ' + this._h(set.source_note) : ''}</div>
          <div><div class="hint">Received</div>${set.received_on ? UI.fmtDate(set.received_on) : (set.source === 'Existing stock' ? 'Not recorded (already in circulation)' : 'not recorded')}</div>
          ${set.notes ? `<div class="field-full"><div class="hint">Notes</div>${this._h(set.notes)}</div>` : ''}
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px;">
          ${canAdd && set.status === 'Active' ? `<button class="btn btn-primary btn-sm" id="set-add">Add pieces</button>` : ''}${canAdd && set.status === 'Active' ? `<button class="btn btn-sm" id="set-stock">Add from stock</button>` : ''}${canManage && set.status === 'Active' ? `<button class="btn btn-sm" id="set-edit">Edit details</button>` : ''}
          ${canManage && set.status === 'Active' && !tpl.length && members.length ? `<button class="btn btn-sm" id="set-std">Use current contents as the standard list</button>` : ''}
          ${canManage && set.status === 'Active' && !members.length ? `<button class="btn btn-sm" id="set-retire">Retire this set</button>` : ''}
          ${canManage && set.status === 'Retired' ? `<button class="btn btn-sm" id="set-unretire">Make active again</button>` : ''}
          ${this._meCan('any') ? `<button class="btn btn-sm" id="set-ultra">Log an ultrasonic load with this set</button>` : ''}
        </div>
      </div>

      <div class="section-title">Contents against the standard list <span class="count">${members.length} piece${members.length === 1 ? '' : 's'}</span></div>
      ${!tpl.length ? `<div class="card card-pad hint">No standard list yet, so there is nothing to compare against.${canManage && members.length ? ' Use the button above to take the current contents as the standard.' : ''}</div>` :
        (issues.length ? `<div class="card card-pad pending-highlight" style="margin-bottom:10px;"><strong>${issues.length} difference${issues.length === 1 ? '' : 's'} from the standard</strong>
          ${issues.map(r => `<div>${this._h((r.model || {}).name)}: ${r.exp ? `expected ${r.exp}` : 'not on the standard list'}, in set ${r.got}</div>`).join('')}</div>`
          : `<div class="card card-pad"><span class="badge badge-pass">Complete</span> every piece on the standard list is in the set.</div>`)}

      <div class="section-title">Pieces</div>
      ${members.length ? `<div class="table-wrap"><table><thead><tr>${this._selTh()}<th>Code</th><th>Instrument</th><th>Serial numbers</th><th>Status</th><th>Cycles</th></tr></thead>
        <tbody>${members.map(i => `<tr data-inst="${i.id}" style="cursor:pointer;">${this._selTd(i)}<td><strong>${this._h(i.internal_code)}</strong></td>
          <td>${this._h(this._name(i))}${this._code(i) ? ` <span class="hint">${this._h(this._code(i))}</span>` : ''}</td>
          <td>${this._numbers(i)}</td><td>${this._statusBadge(i.status)}</td><td>${i.cycle_count}</td></tr>`).join('')}</tbody></table></div><div id="inv-selbar"></div>`
        : '<div class="card card-pad empty-state">No pieces in this set.</div>'}

      <div class="section-title">History</div>
      <div class="card card-pad" id="set-history">Loading…</div>`;
    const root = this._popRoot(), on = (id, fn) => { const el = root.querySelector('#' + id); if (el) el.addEventListener('click', fn); };
    this._wireSel(root, members.map(i => i.id), members.map(i => i.id));
    this._wireBack(null, root);
    root.querySelectorAll('[data-inst]').forEach(tr => tr.addEventListener('click', () => this._go('instrument', { instId: tr.dataset.inst })));
    on('set-add', () => { this.S.circ = set.source === 'Existing stock'; this.S.rows = [this._blankRow()]; this._go('add-pieces'); });
    on('set-stock', () => this._stockDialog(set));
    on('set-ultra', () => { this.S.ultra = [{ kind: 'set', id: set.id }]; this._go('ultrasonic'); });
    on('set-edit', () => this._editSetDialog(set));
    on('set-std', e => this._run(e.target, 'Save the standard list', async () => {
      const counts = {}; members.forEach(i => { counts[i.model_id] = (counts[i.model_id] || 0) + 1; });
      for (const mid of Object.keys(counts)) await DB.setStandardQty(set.id, mid, counts[mid]);
    }, 'Standard list saved', { action: 'manage_sets' }));
    on('set-retire', e => this._run(e.target, 'Retire this set', who => DB.editInventorySet(set, { status: 'Retired' }, who), 'Set retired', { action: 'manage_sets' }));
    on('set-unretire', e => this._run(e.target, 'Reactivate this set', who => DB.editInventorySet(set, { status: 'Active' }, who), 'Set is active again', { action: 'manage_sets' }));
    this._loadHistory('set-history', { setId: set.id });
  },

  _editSetDialog(set) {
    UI.showModal(`
      <h3>Edit ${this._h(set.set_code)}</h3>
      <div class="field"><label>Set name</label><input id="es-name" value="${this._h(set.name)}"></div>
      <div class="field"><label>Manufacturer case number <span class="hint">optional</span></label><input id="es-case" value="${this._h(set.manufacturer_case_number)}"></div>
      <div class="field"><label>Specialty <span class="hint">optional</span></label><input id="es-spec" value="${this._h(set.specialty)}"></div>
      <div class="field"><label>Notes <span class="hint">optional</span></label><textarea id="es-notes">${this._h(set.notes)}</textarea></div>
      <div class="modal-actions"><button class="btn" id="es-cancel">Cancel</button><button class="btn btn-primary" id="es-save">Save</button></div>`);
    document.getElementById('es-cancel').addEventListener('click', () => UI.closeModal());
    document.getElementById('es-save').addEventListener('click', async () => {
      const patch = {
        name: document.getElementById('es-name').value.trim(),
        manufacturer_case_number: document.getElementById('es-case').value.trim() || null,
        specialty: document.getElementById('es-spec').value.trim() || null,
        notes: document.getElementById('es-notes').value.trim() || null
      };
      if (!patch.name) { UI.toast('The set needs a name', true); return; }
      UI.closeModal();   // one modal at a time: close before the PIN prompt
      const changed = {}; Object.keys(patch).forEach(k => { if ((set[k] || null) !== patch[k]) changed[k] = patch[k]; });
      if (!Object.keys(changed).length) return;
      await this._run(null, 'Edit a set', who => DB.editInventorySet(set, changed, who), 'Set updated', { action: 'manage_sets' });
    });
  },

  // ---------- INSTRUMENT DETAIL ----------
  _drawInstrument() {
    const D = this.D, i = D.instById[this.S.instId];
    if (!i) { this._go('list'); return; }
    const inert = this.INERT.includes(i.status), pending = D.requests.find(r => r.instrument_id === i.id);
    // Which buttons show is set by Admin > Inventory privileges (defaults: day-to-day piece handling is
    // open to every staff member with their own PIN; setting up sets, voiding and loaner returns are editor-level;
    // a discard is always decided by a different superuser).
    const pend = i.status === 'Discard pending';
    const canAsk = !inert && !pend && this._meCan('request_discard');
    this._popRoot().innerHTML = `
      ${this._popBack(this.S.popStack[this.S.popStack.length - 1])}
      ${this._header(this._name(i), `<span class="badge badge-neutral">${this._h(i.internal_code)}</span> ${this._statusBadge(i.status)}`)}
      ${pending ? `<div class="card card-pad pending-highlight" style="margin-bottom:14px;"><strong>Discard requested</strong> by ${this._h(pending.requested_by_name)} on ${UI.fmtDate(pending.requested_at)}: ${this._h(pending.reason)}
        <div class="hint">A different superuser has to approve or reject it.</div></div>` : ''}
      <div class="card card-pad" style="margin-bottom:16px;">
        <div class="form-grid">
          <div><div class="hint">CURE asset serial (bundle)</div>${this._asset(i) ? `${this._h(this._asset(i))} <button type="button" class="btn btn-sm" id="in-bundle" style="margin-left:6px;">See the bundle</button>` : '<span class="hint">none recorded</span>'}</div>
          <div><div class="hint">Engraved serial</div>${i.manufacturer_serial ? this._h(i.manufacturer_serial) : (i.serial_unread ? 'sealed in its pouch, to be read' : 'none printed / not recorded')}</div>
          <div><div class="hint">Etched serial</div>${i.etched_serial ? this._h(i.etched_serial) : '<span class="hint">none</span>'}</div>
          <div><div class="hint">Catalog code</div>${this._h(this._code(i)) || '—'}</div>
          <div><div class="hint">Storage label</div>${this._placeBadge(i) || '—'}${i.current_set_id ? ' <span class="hint">' + this._h(this._where(i)) + '</span>' : ''}</div>
          <div><div class="hint">Sterilization cycles</div>${i.cycle_count}</div>
          <div><div class="hint">Source</div>${this._h(this._srcLabel(i.source))}${i.source_note ? ' · ' + this._h(i.source_note) : ''}</div>
          <div><div class="hint">Received</div>${i.received_on ? UI.fmtDate(i.received_on) : (i.source === 'Existing stock' ? 'Not recorded (already in circulation)' : 'not recorded')}</div>
          ${i.notes ? `<div class="field-full"><div class="hint">Notes</div>${this._h(i.notes)}</div>` : ''}
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px;">
          ${!inert && !pend && this._meCan('edit_instrument') ? `<button class="btn btn-primary btn-sm" id="in-edit">Edit serials / notes</button>` : ''}
          ${!inert && !pend && !i.current_set_id && this._meCan('change_label') ? `<button class="btn btn-sm" id="in-label">Change storage label</button>` : ''}
          ${!this._meCan('any') ? '' : i.status === 'Missing' ? `<button class="btn btn-sm" id="in-found">Mark as found</button>` : (!inert && i.status !== 'Discard pending' ? `<button class="btn btn-sm" id="in-missing">Report missing</button>` : '')}
          ${this._meCan('any') && !inert && i.status !== 'Discard pending' ? `<button class="btn btn-sm" id="in-send">Send out (repair, sharpening, cleaning, inspection…)</button><button class="btn btn-sm" id="in-ultra">Ultrasonic load</button>` : ''}
          ${i.current_set_id && !inert && !pend && this._meCan('take_out') ? `<button class="btn btn-sm" id="in-remove">Take out of its set</button>` : ''}${i.current_set_id && !inert && !pend && this._meCan('replace') ? `<button class="btn btn-sm" id="in-replace">Replace this piece</button>` : ''}${!inert && !pend && i.status === 'In service' && this._meCan('move_piece') ? `<button class="btn btn-sm" id="in-move">${i.current_set_id ? 'Move to another set' : 'Put into a set'}</button>` : ''}
          ${canAsk ? `<button class="btn btn-danger btn-sm" id="in-discard">Damaged, can't be repaired (request discard)</button>` : ''}
          ${!inert && !pend && this._meCan('void') ? `<button class="btn btn-sm" id="in-void">Entered in error (void)</button>` : ''}
          ${i.source === 'Loaner' && !inert && this._meCan('return_owner') ? `<button class="btn btn-sm" id="in-owner">Returned to its owner</button>` : ''}
        </div>
      </div>
      <div class="section-title">History</div>
      <div class="card card-pad" id="in-history">Loading…</div>`;
    const root = this._popRoot(), on = (id, fn) => { const el = root.querySelector('#' + id); if (el) el.addEventListener('click', fn); };
    this._wireBack(null, root);
    on('in-edit', () => this._editInstrumentDialog(i));
    on('in-bundle', () => this._go('bundle', { bundleId: i.bundle_id }));
    on('in-label', () => this._labelDialog(i));
    on('in-missing', e => this._askReason('Report missing', 'Where was it last seen? (optional)', false, async (reason, who) => {
      await DB.inventoryEvent({ instrument_id: i.id, set_id: i.current_set_id, event_type: 'missing', note: reason || null }, who);
    }, 'Marked as missing', 'any'));
    on('in-found', e => this._run(e.target, 'Mark as found', who => DB.inventoryEvent({ instrument_id: i.id, set_id: i.current_set_id, event_type: 'found' }, who), 'Marked as found', { action: 'any' }));
    on('in-send', () => { App.pendingInstrumentPick = { instrument_id: i.id }; App.navigate('instruments'); });
    on('in-ultra', () => { this.S.ultra = [{ kind: 'instrument', id: i.id }]; this._go('ultrasonic'); });
    on('in-remove', () => this._removeDialog(i));
    on('in-move', () => this._moveDialog(i));
    on('in-replace', () => { this.S.prefill = { setId: i.current_set_id, replacesId: i.id }; this._go('receive-inst'); });
    on('in-discard', () => this._askReason('Damaged, can\'t be repaired', 'What is wrong with it? (a superuser has to approve the discard)', true, (reason, who) => DB.requestDiscard(i, reason, who), 'Discard requested. A superuser has to approve it.', 'request_discard'));
    on('in-void', () => this._askReason('Void this entry', 'What was wrong with the entry?', true, (reason, who) =>
      DB.inventoryEvent({ instrument_id: i.id, set_id: i.current_set_id, event_type: 'voided', note: reason }, who), 'Entry voided', 'void'));
    on('in-owner', e => this._run(e.target, 'Return to its owner', who => DB.inventoryEvent({ instrument_id: i.id, event_type: 'returned_to_owner' }, who), 'Marked as returned to its owner', { action: 'return_owner' }));
    this._loadHistory('in-history', { instrumentId: i.id });
  },

  // A small reason dialog, then the PIN prompt (the dialog closes first).
  _askReason(title, prompt, required, fn, okMsg, action) {
    UI.showModal(`
      <h3>${this._h(title)}</h3>
      <div class="field"><label>${this._h(prompt)}</label><textarea id="ar-reason" rows="3"></textarea></div>
      <div class="modal-actions"><button class="btn" id="ar-cancel">Cancel</button><button class="btn btn-primary" id="ar-ok">Continue</button></div>`);
    document.getElementById('ar-cancel').addEventListener('click', () => UI.closeModal());
    document.getElementById('ar-ok').addEventListener('click', async () => {
      const reason = document.getElementById('ar-reason').value.trim();
      if (required && !reason) { UI.toast('Please give a reason', true); return; }
      UI.closeModal();
      const ok = await this._run(null, title, who => fn(reason, who), okMsg, { action: action || 'manage_sets' });
      if (!ok) this._askAgainHint();
    });
  },
  _askAgainHint() { /* the failure toast already explains; the person can tap the button again */ },

  _editInstrumentDialog(i) {
    UI.showModal(`
      <h3>Edit ${this._h(i.internal_code)}</h3>
      <div class="field"><label>Engraved serial <span class="hint">leave blank if none is printed</span></label><input id="ei-serial" value="${this._h(i.manufacturer_serial)}">
        ${!i.manufacturer_serial ? `<label style="display:block;margin-top:6px;"><input type="checkbox" id="ei-un" ${i.serial_unread ? 'checked' : ''}> Still sealed in its pouch, serial not read yet</label>` : ''}</div>
      <div class="field"><label>Etched serial <span class="hint">a second number etched on some instruments</span></label><input id="ei-etched" value="${this._h(i.etched_serial)}"></div>
      <div class="field"><label>CURE asset serial <span class="hint">${this._asset(i) ? 'the bundle this piece belongs to' : 'assigned by CURE staff to the whole bundle'}</span></label>
        ${this._asset(i) ? `<input id="ei-asset" value="${this._h(this._asset(i))}" disabled>` : `<input id="ei-asset" placeholder="leave blank if it has none">`}</div>
      <div class="field"><label>Notes</label><textarea id="ei-notes">${this._h(i.notes)}</textarea></div>
      <div class="modal-actions"><button class="btn" id="ei-cancel">Cancel</button><button class="btn btn-primary" id="ei-save">Save</button></div>`);
    document.getElementById('ei-cancel').addEventListener('click', () => UI.closeModal());
    document.getElementById('ei-save').addEventListener('click', async () => {
      const serial = document.getElementById('ei-serial').value.trim() || null, notes = document.getElementById('ei-notes').value.trim() || null;
      const etched = document.getElementById('ei-etched').value.trim() || null, asset = this._asset(i) ? '' : document.getElementById('ei-asset').value.trim();
      const patch = {};
      if (serial !== (i.manufacturer_serial || null)) patch.manufacturer_serial = serial;
      if (etched !== (i.etched_serial || null)) patch.etched_serial = etched;
      const unEl = document.getElementById('ei-un'), wantUnread = !serial && !!(unEl && unEl.checked);
      if (wantUnread !== !!i.serial_unread) patch.serial_unread = wantUnread;   // a serial that is read clears the "to be read" flag
      if (notes !== (i.notes || null)) patch.notes = notes;
      const eb = asset && this.D.bundleByAsset[DB._assetKey(asset)];
      if (eb && eb.model_id !== i.model_id) { UI.toast(`CURE asset ${eb.asset_serial} is already registered for a different instrument`, true); return; }
      const warn = this._dupWarnings([{ name: this._name(i), code: this._code(i), asset: asset || this._asset(i), serial, etched }], i.id);
      UI.closeModal();
      if (!Object.keys(patch).length && !asset) return;
      if (warn.length && !(await this._confirmWarnings(warn))) return;
      await this._run(null, 'Edit an instrument', async who => {
        if (asset) patch.bundle_id = await DB.ensureBundleFor(i.model_id, asset, { source: i.source, source_note: i.source_note, received_on: i.received_on }, who);
        await DB.editInstrument(i, patch, who);
      }, 'Saved', { action: 'edit_instrument' });
    });
  },

  _labelDialog(i) {
    UI.showModal(`
      <h3>Storage label for ${this._h(i.internal_code)}</h3>
      <div class="field"><label>Where is it kept?</label>
        <select id="lb-kind">${this.PLACE_KINDS.map(([v, t]) => `<option value="${v}" ${i.loose_kind === v ? 'selected' : ''}>${this._h(t)}</option>`).join('')}</select></div>
      <div class="modal-actions"><button class="btn" id="lb-cancel">Cancel</button><button class="btn btn-primary" id="lb-ok">Continue</button></div>`);
    document.getElementById('lb-cancel').addEventListener('click', () => UI.closeModal());
    document.getElementById('lb-ok').addEventListener('click', async () => {
      const kind = document.getElementById('lb-kind').value;
      UI.closeModal();
      if (kind === i.loose_kind) return;
      await this._run(null, 'Change the storage label', who => DB.editInstrument(i, { loose_kind: kind }, who), 'Label changed', { action: 'change_label' });
    });
  },

  // Move a piece to another set, or put a spare / unsterile piece into a set. Logged as take-out + add, both under the confirmer's name.
  _moveDialog(i) {
    const D = this.D, sets = D.sets.filter(x => x.status === 'Active' && x.id !== i.current_set_id);
    const from = i.current_set_id ? D.setById[i.current_set_id] : null;
    if (!sets.length) { UI.toast('There is no other active set to move it to', true); return; }
    UI.showModal(`
      <h3>${from ? 'Move' : 'Put'} ${this._h(i.internal_code)} ${from ? 'to another set' : 'into a set'}</h3>
      <div class="hint" style="margin-bottom:10px;">${this._h(this._name(i))}${from ? ` · now in ${this._h(from.set_code)} (${this._h(from.name)})` : ' · now ' + this._h(this._where(i) || 'in stock')}</div>
      <div class="field"><label>Which set?</label>
        <select id="mv-set">${sets.map(x => `<option value="${x.id}">${this._h(x.set_code)} · ${this._h(x.name)}</option>`).join('')}</select></div>
      <div class="field"><label>Reason <span class="hint">optional</span></label><input id="mv-note"></div>
      <div class="modal-actions"><button class="btn" id="mv-cancel">Cancel</button><button class="btn btn-primary" id="mv-ok">Continue</button></div>`);
    document.getElementById('mv-cancel').addEventListener('click', () => UI.closeModal());
    document.getElementById('mv-ok').addEventListener('click', async () => {
      const to = D.setById[document.getElementById('mv-set').value], note = document.getElementById('mv-note').value.trim();
      UI.closeModal();
      await this._run(null, 'Move a piece', who => DB.movePiecesToSet([i], to, who, note, D.setById), `${i.internal_code} is now in ${to.set_code}`, { action: 'move_piece' });
    });
  },
  // Pick pieces that are already in the system (spare pouches, unsterile storage) and put them into this set.
  _stockDialog(set) {
    const D = this.D, picked = new Set();
    const stock = D.instruments.filter(x => this._active(x) && x.status === 'In service' && !x.current_set_id);
    UI.showModal(`
      <h3>Add from stock to ${this._h(set.name)}</h3>
      <div class="hint" style="margin-bottom:8px;">Pieces already in the system that are not in any set. Search by name or by any serial number.</div>
      <input id="fs-q" placeholder="Name or serial number" style="width:100%;margin-bottom:8px;">
      <div id="fs-list" style="max-height:46vh;overflow-y:auto;border:1px solid var(--line);border-radius:8px;"></div>
      <div class="modal-actions"><button class="btn" id="fs-cancel">Cancel</button><button class="btn btn-primary" id="fs-ok" disabled>Add to set</button></div>`);
    const list = document.getElementById('fs-list'), ok = document.getElementById('fs-ok');
    const draw = () => {
      const q = document.getElementById('fs-q').value.trim().toLowerCase();
      const hit = stock.filter(x => !q || this._name(x).toLowerCase().includes(q) || this._serialMatch(x, q)).slice(0, 100);
      list.innerHTML = hit.length ? hit.map(x => `<label style="display:flex;gap:10px;align-items:flex-start;padding:8px 10px;border-top:1px solid var(--line);cursor:pointer;min-width:0;">
          <input type="checkbox" data-id="${x.id}" ${picked.has(x.id) ? 'checked' : ''} style="margin-top:3px;">
          <span style="min-width:0;overflow-wrap:anywhere;"><strong>${this._h(this._name(x))}</strong><br><span class="hint">${this._h(x.internal_code)} · ${this._numbers(x).replace(/<[^>]*>/g, '')} · ${x.loose_kind === 'Loose' ? 'Unsterile storage' : 'Spare pouch'}</span></span></label>`).join('')
        : `<div class="hint" style="padding:12px;">${stock.length ? 'Nothing matches that search.' : 'No spare or unsterile pieces are waiting. Take a piece out of a set, or use Add pieces for new ones.'}</div>`;
      list.querySelectorAll('input[data-id]').forEach(c => c.addEventListener('change', () => { c.checked ? picked.add(c.dataset.id) : picked.delete(c.dataset.id); upd(); }));
      if (stock.filter(x => !q || this._name(x).toLowerCase().includes(q) || this._serialMatch(x, q)).length > 100) list.insertAdjacentHTML('beforeend', '<div class="hint" style="padding:8px 10px;">Showing the first 100. Narrow the search to see the rest.</div>');
    };
    const upd = () => { ok.disabled = !picked.size; ok.textContent = picked.size ? `Add ${picked.size} to set` : 'Add to set'; };
    document.getElementById('fs-q').addEventListener('input', draw); draw();
    document.getElementById('fs-cancel').addEventListener('click', () => UI.closeModal());
    ok.addEventListener('click', async () => {
      const pcs = stock.filter(x => picked.has(x.id)); UI.closeModal(); if (!pcs.length) return;
      await this._run(null, 'Add pieces to a set', who => DB.movePiecesToSet(pcs, set, who, '', D.setById), `${pcs.length} piece${pcs.length === 1 ? '' : 's'} added to ${set.set_code}`, { action: 'add_pieces' });
    });
  },

  // ---------- bulk edit (tick pieces in a list, then Bulk actions) ----------
  BULK_ACTIONS: ['change_label', 'edit_instrument', 'move_piece', 'take_out', 'void'],
  _canBulk() { return this.BULK_ACTIONS.some(a => this._meCan(a)); },
  _selTh() { return this._canBulk() ? '<th class="sel-col"><input type="checkbox" data-selall aria-label="Select every piece shown"></th>' : ''; },
  _selTd(i) {
    if (!this._canBulk()) return '';
    return this._active(i) ? `<td class="sel-col"><input type="checkbox" data-sel="${i.id}" ${this.S.sel.has(i.id) ? 'checked' : ''} aria-label="Select ${this._h(i.internal_code)}"></td>` : '<td class="sel-col"></td>';
  },
  _selected() { const m = {}; this.D.instruments.forEach(i => { m[i.id] = i; }); return [...this.S.sel].map(id => m[id]).filter(i => i && this._active(i)); },
  // shownIds: the rows drawn on screen. matchIds: every piece that matches the current search (may be more than is drawn).
  _wireSel(root, shownIds, matchIds) {
    if (!this._canBulk()) return;
    const S = this.S, boxes = [...root.querySelectorAll('input[data-sel]')], all = root.querySelector('input[data-selall]');
    const activeMatch = matchIds.filter(id => { const x = this.D.instruments.find(i => i.id === id); return x && this._active(x); });
    let last = null;
    const paint = () => {
      boxes.forEach(b => { b.checked = S.sel.has(b.dataset.sel); const tr = b.closest('tr'); if (tr) tr.classList.toggle('is-sel', b.checked); });
      if (all) { const n = boxes.filter(b => b.checked).length; all.checked = !!boxes.length && n === boxes.length; all.indeterminate = n > 0 && n < boxes.length; }
      this._drawSelBar(root, activeMatch, paint);
    };
    root.querySelectorAll('.sel-col').forEach(td => td.addEventListener('click', e => e.stopPropagation()));
    boxes.forEach((b, k) => b.addEventListener('click', e => {
      if (e.shiftKey && last !== null) { const [a, z] = [Math.min(last, k), Math.max(last, k)]; for (let n = a; n <= z; n++) (b.checked ? S.sel.add(boxes[n].dataset.sel) : S.sel.delete(boxes[n].dataset.sel)); }
      else (b.checked ? S.sel.add(b.dataset.sel) : S.sel.delete(b.dataset.sel));
      last = k; paint();
    }));
    if (all) all.addEventListener('click', () => { boxes.forEach(b => (all.checked ? S.sel.add(b.dataset.sel) : S.sel.delete(b.dataset.sel))); paint(); });
    paint();
  },
  _drawSelBar(root, activeMatch, repaint) {
    const bar = root.querySelector('#inv-selbar'); if (!bar) return;
    const S = this.S, n = this._selected().length;
    if (!n) { bar.innerHTML = ''; return; }
    const canEdit = ['change_label', 'edit_instrument', 'move_piece', 'take_out'].some(a => this._meCan(a));
    const more = activeMatch.length > n && activeMatch.length > root.querySelectorAll('input[data-sel]').length;
    bar.innerHTML = `<div class="inv-selbar" role="region" aria-label="Bulk actions">
      <strong>${n} selected</strong>
      ${more ? `<button class="btn btn-sm" id="bk-allmatch">Select all ${activeMatch.length} that match</button>` : ''}
      <select id="bk-act" aria-label="Bulk action"><option value="">Bulk actions</option>${canEdit ? '<option value="edit">Edit…</option>' : ''}${this._meCan('void') ? '<option value="void">Void (entered in error)…</option>' : ''}</select>
      <button class="btn btn-sm btn-primary" id="bk-apply">Apply</button>
      <button class="btn btn-sm" id="bk-clear">Clear</button></div>`;
    const am = bar.querySelector('#bk-allmatch');
    if (am) am.addEventListener('click', () => { activeMatch.forEach(id => S.sel.add(id)); repaint(); });
    bar.querySelector('#bk-clear').addEventListener('click', () => { S.sel.clear(); repaint(); });
    bar.querySelector('#bk-apply').addEventListener('click', () => {
      const a = bar.querySelector('#bk-act').value, pcs = this._selected();
      if (!a) { UI.toast('Choose a bulk action first', true); return; }
      if (a === 'edit') this._bulkEditDialog(pcs); else this._bulkVoidDialog(pcs);
    });
  },
  // What a bulk edit would do, piece by piece. Pieces that a field cannot apply to are skipped and said so, never changed silently.
  _bulkPlan(pcs, f) {
    const D = this.D, lines = [], skipped = {}, plan = { patches: [], out: [], put: [], touched: new Set(), actions: new Set(), error: '' };
    const skip = (why, i) => { (skipped[why] = skipped[why] || []).push(i); };
    const pend = i => !!D.requests.find(r => r.instrument_id === i.id);
    const toSet = f.st === 'put' ? D.setById[f.set] : null;
    const patchOf = new Map(); const patch = (i, o) => { patchOf.set(i.id, Object.assign(patchOf.get(i.id) || {}, o)); plan.touched.add(i.id); };
    let putIds = new Set();
    if (toSet) {
      const ok = pcs.filter(i => i.status === 'In service' && !pend(i) && i.current_set_id !== toSet.id);
      pcs.forEach(i => { if (!ok.includes(i)) skip(i.current_set_id === toSet.id ? 'already in that set' : 'not in service, or a discard is pending', i); });
      plan.put = ok; ok.forEach(i => { plan.touched.add(i.id); putIds.add(i.id); }); plan.actions.add('move_piece');
      lines.push(`Put into ${toSet.set_code} · ${toSet.name}: <strong>${ok.length}</strong>${ok.some(i => i.current_set_id) ? ` <span class="hint">(${ok.filter(i => i.current_set_id).length} are taken out of another set first)</span>` : ''}`);
    }
    if (f.st === 'out') {
      const ok = pcs.filter(i => i.current_set_id && !pend(i));
      pcs.forEach(i => { if (!ok.includes(i)) skip(i.current_set_id ? 'a discard is pending' : 'not in a set', i); });
      plan.out = ok; ok.forEach(i => plan.touched.add(i.id)); plan.actions.add('take_out');
      lines.push(`Take out of their sets (${f.kind === 'Loose' ? 'unsterile storage' : 'spare pouch'}): <strong>${ok.length}</strong>`);
    }
    if (f.lb) {
      const ok = pcs.filter(i => !i.current_set_id && !putIds.has(i.id) && i.loose_kind !== f.lb);
      pcs.forEach(i => { if (!ok.includes(i) && !putIds.has(i.id) && !(f.st === 'out' && i.current_set_id)) skip(i.current_set_id ? 'in a set, so it has no storage label' : 'already has that label', i); });
      ok.forEach(i => patch(i, { loose_kind: f.lb })); if (ok.length) plan.actions.add('change_label');
      lines.push(`Storage label → ${this.PLACE_LABEL[f.lb]}: <strong>${ok.length}</strong>`);
    }
    if (f.as) {
      const need = pcs.filter(i => !i.bundle_id), models = [...new Set(need.map(i => i.model_id))];
      pcs.forEach(i => { if (i.bundle_id) skip('already has a CURE asset serial', i); });
      const eb = D.bundleByAsset[DB._assetKey(f.as)];
      if (!f.asv) plan.error = 'Type the CURE asset serial to assign.';
      else if (models.length > 1) plan.error = 'To assign a CURE asset serial, select pieces of one instrument type only.';
      else if (eb && models.length && eb.model_id !== models[0]) plan.error = `CURE asset ${eb.asset_serial} is already registered for a different instrument.`;
      else { plan.assign = need.length ? { asset: f.asv, modelId: models[0], pieces: need } : null; need.forEach(i => plan.touched.add(i.id)); plan.actions.add('edit_instrument'); }
      lines.push(`CURE asset serial → ${this._h(f.asv || '…')}: <strong>${need.length}</strong>`);
    }
    if (f.nt) {
      const txt = (f.ntv || '').trim(); let n = 0;
      if (f.nt !== 'clear' && !txt) plan.error = plan.error || 'Type the note text.';
      else pcs.forEach(i => {
        const cur = i.notes || '', nv = f.nt === 'clear' ? null : (f.nt === 'replace' ? txt : (cur ? cur + '\n' + txt : txt));
        if ((nv || null) === (cur || null)) { skip('notes already say that', i); return; }
        patch(i, { notes: nv }); n++;
      });
      if (n) plan.actions.add('edit_instrument');
      lines.push(`Notes (${{ append: 'add to the end', replace: 'replace', clear: 'clear' }[f.nt]}): <strong>${n}</strong>`);
    }
    // the same patch for many pieces is sent as one request
    patchOf.forEach((pt, id) => { plan.patches.push({ inst: pcs.find(x => x.id === id), patch: pt }); });
    plan.lines = lines; plan.skipped = skipped;
    return plan;
  },
  _bulkEditDialog(pcs) {
    if (!pcs.length) return;
    const D = this.D, can = a => this._meCan(a), sets = D.sets.filter(x => x.status === 'Active');
    const byName = {}; pcs.forEach(i => { const n = this._name(i); byName[n] = (byName[n] || 0) + 1; });
    const names = Object.keys(byName); const sum = names.slice(0, 3).map(n => `${this._h(n)} ×${byName[n]}`).join(', ') + (names.length > 3 ? `, and ${names.length - 3} more type${names.length - 3 === 1 ? '' : 's'}` : '');
    const putOk = can('move_piece') && sets.length, outOk = can('take_out');
    UI.showModal(`
      <h3>Bulk edit ${pcs.length} piece${pcs.length === 1 ? '' : 's'}</h3>
      <div class="hint" style="margin-bottom:10px;">${sum}. Fields left on “No change” are not touched.</div>
      ${can('change_label') ? `<div class="field"><label>Storage label <span class="hint">pieces not in a set</span></label><select id="bk-lb"><option value="">— No change —</option>${this.PLACE_KINDS.map(([v, t]) => `<option value="${v}">${this._h(t)}</option>`).join('')}</select></div>` : ''}
      ${putOk || outOk ? `<div class="field"><label>Set</label><select id="bk-st"><option value="">— No change —</option>${putOk ? '<option value="put">Put into a set…</option>' : ''}${outOk ? '<option value="out">Take out of their sets…</option>' : ''}</select>
        <select id="bk-set" style="display:none;margin-top:6px;">${sets.map(x => `<option value="${x.id}">${this._h(x.set_code)} · ${this._h(x.name)}</option>`).join('')}</select>
        <select id="bk-kind" style="display:none;margin-top:6px;">${this.PLACE_KINDS.map(([v, t]) => `<option value="${v}">${this._h(t)}</option>`).join('')}</select></div>` : ''}
      ${can('edit_instrument') ? `<div class="field"><label>CURE asset serial <span class="hint">pieces that have none</span></label><select id="bk-as"><option value="">— No change —</option><option value="assign">Assign this number…</option></select>
        <input id="bk-asv" placeholder="CURE asset serial" style="display:none;margin-top:6px;">
        </div><div class="field"><label>Notes</label><select id="bk-nt"><option value="">— No change —</option><option value="append">Add to the end of each note</option><option value="replace">Replace each note</option><option value="clear">Clear the notes</option></select>
        <input id="bk-ntv" placeholder="Note text" style="display:none;margin-top:6px;"></div>` : ''}
      <div id="bk-sum" class="hint" style="margin:6px 0 2px;"></div>
      <div class="modal-actions"><button class="btn" id="bk-cancel">Cancel</button><button class="btn btn-primary" id="bk-ok" disabled>Update</button></div>`);
    const $ = id => document.getElementById(id), val = id => ($(id) ? $(id).value : '');
    const read = () => ({ lb: val('bk-lb'), st: val('bk-st'), set: val('bk-set'), kind: val('bk-kind') || 'Spare pouched', as: val('bk-as'), asv: val('bk-asv').trim(), nt: val('bk-nt'), ntv: val('bk-ntv') });
    let plan = null;
    const upd = () => {
      const f = read();
      if ($('bk-set')) $('bk-set').style.display = f.st === 'put' ? '' : 'none'; if ($('bk-kind')) $('bk-kind').style.display = f.st === 'out' ? '' : 'none';
      if ($('bk-asv')) $('bk-asv').style.display = f.as ? '' : 'none'; if ($('bk-ntv')) $('bk-ntv').style.display = (f.nt && f.nt !== 'clear') ? '' : 'none';
      plan = this._bulkPlan(pcs, f);
      const sk = Object.keys(plan.skipped).map(w => `${plan.skipped[w].length} skipped: ${w}`);
      $('bk-sum').innerHTML = (plan.lines.length ? plan.lines.map(l => `<div>${l}</div>`).join('') : 'Choose what to change.')
        + (sk.length ? `<div style="margin-top:4px;">${sk.map(x => this._h(x)).join('<br>')}</div>` : '') + (plan.error ? `<div style="color:var(--red);margin-top:4px;">${this._h(plan.error)}</div>` : '');
      const n = plan.touched.size; $('bk-ok').disabled = !n || !!plan.error; $('bk-ok').textContent = n ? `Update ${n} piece${n === 1 ? '' : 's'}` : 'Update';
    };
    ['bk-lb', 'bk-st', 'bk-set', 'bk-kind', 'bk-as', 'bk-nt'].forEach(id => $(id) && $(id).addEventListener('change', upd));
    ['bk-asv', 'bk-ntv'].forEach(id => $(id) && $(id).addEventListener('input', upd));
    upd();
    $('bk-cancel').addEventListener('click', () => UI.closeModal());
    $('bk-ok').addEventListener('click', async () => {
      const f = read(); plan = this._bulkPlan(pcs, f); UI.closeModal(); if (!plan.touched.size || plan.error) return;
      const toSet = f.st === 'put' ? D.setById[f.set] : null;
      const ok = await this._run(null, 'Bulk edit', who => DB.bulkEditPieces(plan, { toSet, kind: f.kind, setById: D.setById, bundleById: D.bundleById, byBundle: D.byBundle }, who),
        `${plan.touched.size} piece${plan.touched.size === 1 ? '' : 's'} updated`, { action: [...plan.actions] });
      if (ok) { this.S.sel.clear(); this._redrawAfterBulk(); }
    });
  },
  _bulkVoidDialog(pcs) {
    const pend = i => !!this.D.requests.find(r => r.instrument_id === i.id), ok = pcs.filter(i => !pend(i));
    UI.showModal(`
      <h3>Void ${ok.length} entr${ok.length === 1 ? 'y' : 'ies'}</h3>
      <div class="hint" style="margin-bottom:10px;">For pieces that should never have been entered. They leave their sets and stop counting. The entries stay in the history.${pcs.length > ok.length ? ` ${pcs.length - ok.length} skipped: a discard is pending.` : ''}</div>
      <div class="field"><label>What was wrong with the entries? <span class="hint">required</span></label><input id="bv-reason"></div>
      <div class="modal-actions"><button class="btn" id="bv-cancel">Cancel</button><button class="btn btn-danger" id="bv-ok" disabled>Void ${ok.length}</button></div>`);
    const r = document.getElementById('bv-reason'), b = document.getElementById('bv-ok');
    r.addEventListener('input', () => { b.disabled = !r.value.trim() || !ok.length; });
    document.getElementById('bv-cancel').addEventListener('click', () => UI.closeModal());
    b.addEventListener('click', async () => {
      const reason = r.value.trim(); UI.closeModal(); if (!reason || !ok.length) return;
      const done = await this._run(null, 'Void entries', who => DB.voidPieces(ok, reason, who), `${ok.length} entr${ok.length === 1 ? 'y' : 'ies'} voided`, { action: 'void' });
      if (done) { this.S.sel.clear(); this._redrawAfterBulk(); }
    });
  },
  _redrawAfterBulk() { this._draw(); },


  _removeDialog(i) {
    UI.showModal(`
      <h3>Take ${this._h(i.internal_code)} out of its set</h3>
      <div class="field"><label>Where does it go now?</label>
        <select id="rm-kind"><option value="Spare pouched">Spare (individual pouch)</option><option value="Loose">Unsterile storage</option></select></div>
      <div class="field"><label>Reason <span class="hint">optional</span></label><input id="rm-note"></div>
      <div class="modal-actions"><button class="btn" id="rm-cancel">Cancel</button><button class="btn btn-primary" id="rm-ok">Continue</button></div>`);
    document.getElementById('rm-cancel').addEventListener('click', () => UI.closeModal());
    document.getElementById('rm-ok').addEventListener('click', async () => {
      const kind = document.getElementById('rm-kind').value, note = document.getElementById('rm-note').value.trim();
      UI.closeModal();
      await this._run(null, 'Take out of a set', who => DB.inventoryEvent({
        instrument_id: i.id, set_id: i.current_set_id, event_type: 'removed_from_set', note: note || null, details: { loose_kind: kind }
      }, who), 'Taken out of the set', { action: 'take_out' });
    });
  },

  // ---------- number checks and the "already in the system" suggestions ----------
  // Pieces of a bundle may share an engraved or etched number, so a repeat is only flagged when it sits under a different CURE asset serial.
  _dupWarnings(lines, ignoreId) {
    const D = this.D, out = [], seen = {};
    lines.forEach(r => {
      const mid = (D.models.find(m => DB._modelKey(m.name, m.catalog_code) === DB._modelKey(r.name, r.code)) || {}).id, ak = DB._assetKey(r.asset);
      [['serial', 'engraved', 'manufacturer_serial'], ['etched', 'etched', 'etched_serial']].forEach(([f, label, col]) => {
        const v = String(r[f] || '').trim().toLowerCase(); if (!v) return;
        const key = (mid || DB._modelKey(r.name, r.code)) + '|' + label + '|' + v;
        if (seen[key] !== undefined && seen[key] !== ak) out.push(`${label} number ${String(r[f]).trim()} is typed under two different CURE asset numbers`);
        seen[key] = ak;
        if (mid) {
          const dup = D.instruments.find(x => x.id !== ignoreId && x.model_id === mid && String(x[col] || '').toLowerCase() === v && DB._assetKey(this._asset(x)) !== ak);
          if (dup) out.push(`${label} number ${String(r[f]).trim()} is already on ${dup.internal_code}${this._asset(dup) ? ' (CURE ' + this._asset(dup) + ')' : ' (no asset number)'}`);
        }
      });
    });
    return Array.from(new Set(out));
  },
  _confirmWarnings(lines) {
    return new Promise(resolve => {
      UI.showModal(`
        <h3>Check these numbers</h3>
        <div class="hint" style="margin-bottom:8px;">The same instrument type already has these numbers on a different bundle. That is fine if CURE used the same number twice. Otherwise go back and check the spelling.</div>
        <ul style="margin:0 0 12px 18px;">${lines.slice(0, 8).map(l => `<li>${this._h(l)}</li>`).join('')}${lines.length > 8 ? `<li>…and ${lines.length - 8} more</li>` : ''}</ul>
        <div class="modal-actions"><button class="btn" id="cw-no">Go back</button><button class="btn btn-primary" id="cw-yes">Save anyway</button></div>`);
      document.getElementById('cw-no').addEventListener('click', () => { UI.closeModal(); resolve(false); });
      document.getElementById('cw-yes').addEventListener('click', () => { UI.closeModal(); resolve(true); });
    });
  },
  async _collectChecked() {
    const c = this._collectPieces();
    if (c.error) { UI.toast(c.error, true); return null; }
    if (c.warnings.length && !(await this._confirmWarnings(c.warnings))) return null;
    return c;
  },

  // A small panel under the input being typed in: what the system already knows about that name or number.
  _histItems(kind, text) {
    const D = this.D, t = text.trim().toLowerCase(), out = [];
    if (t.length < 2) return out;
    if (kind === 'name') {
      D.models.filter(m => (m.name + ' ' + (m.catalog_code || '')).toLowerCase().includes(t)).slice(0, 6).forEach(m => {
        const list = D.byModel[m.id] || [], b = this._breakdown(list), bn = new Set(list.filter(i => i.bundle_id).map(i => i.bundle_id)).size;
        out.push({ title: m.name + (m.catalog_code ? '  ·  ' + m.catalog_code : ''), sub: list.length ? `${b.total} piece${b.total === 1 ? '' : 's'} · ${bn} bundle${bn === 1 ? '' : 's'} · ${this._breakdownText(b)}` : 'in the catalog, no pieces yet', fill: { name: m.name, code: m.catalog_code || '' } });
      });
    } else if (kind === 'asset') {
      D.bundles.filter(b => b.asset_serial.toLowerCase().includes(t)).slice(0, 6).forEach(b => {
        const m = D.modelById[b.model_id] || {}, list = D.byBundle[b.id] || [], bb = this._breakdown(list);
        out.push({ title: `CURE ${b.asset_serial}  ·  ${m.name || ''}`, sub: `${list.length} piece${list.length === 1 ? '' : 's'} entered${b.pieces_expected ? ' of ' + b.pieces_expected : ''} · ${this._breakdownText(bb)} (new pieces will join this bundle)`, fill: { asset: b.asset_serial, name: m.name || '', code: m.catalog_code || '' } });
      });
    } else {
      D.instruments.filter(i => [i.manufacturer_serial, i.etched_serial].filter(Boolean).join(' ').toLowerCase().includes(t)).slice(0, 6).forEach(i => {
        out.push({ title: `${i.internal_code}  ·  ${this._name(i)}`, sub: [i.manufacturer_serial ? 'engraved ' + i.manufacturer_serial : '', i.etched_serial ? 'etched ' + i.etched_serial : '', this._asset(i) ? 'CURE ' + this._asset(i) : 'no asset number', this._where(i)].filter(Boolean).join(' · ') });
      });
    }
    return out;
  },
  _histShow(input) {
    const kind = input.dataset.hist, items = this._histItems(kind, input.value);
    let el = document.getElementById('inv-hist');
    if (!items.length) { if (el) el.classList.add('hidden'); return; }
    if (!el) {
      el = document.createElement('div'); el.id = 'inv-hist'; el.className = 'inv-hist'; document.body.appendChild(el);
      el.addEventListener('mousedown', e => e.preventDefault());   // keep the input focused while choosing
    }
    const head = { name: 'Already in the catalog', asset: 'CURE asset numbers already in the system', serial: 'Already recorded with this number', etched: 'Already recorded with this number' }[kind];
    el.innerHTML = `<div class="inv-hist-head">${head}</div>` + items.map((it, n) => `<div class="inv-hist-item ${it.fill ? 'pick' : ''}" data-n="${n}"><div>${this._h(it.title)}</div><div class="hint">${this._h(it.sub)}</div></div>`).join('');
    el.classList.remove('hidden');
    const r = input.getBoundingClientRect(), w = Math.min(460, window.innerWidth - 16);
    el.style.width = w + 'px'; el.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + 'px';
    const h = el.offsetHeight;
    el.style.top = (r.bottom + h + 8 > window.innerHeight && r.top > h + 8 ? r.top - h - 4 : r.bottom + 4) + 'px';
    el.querySelectorAll('.pick').forEach(d => d.addEventListener('click', () => {
      const f = items[+d.dataset.n].fill, tr = input.closest('tr'), q = sel => (tr ? tr.querySelector('.r-' + sel) : document.getElementById('ri-' + sel));
      Object.keys(f).forEach(k => { const t = q(k); if (t && (f[k] || !t.value) && (k === kind || !t.value.trim() || k === 'name' || k === 'code')) t.value = f[k]; });
      el.classList.add('hidden');
      if (tr) this._readRows();
    }));
  },
  _histBind(root) {
    if (root._histBound) return; root._histBound = true;
    const hide = () => { const el = document.getElementById('inv-hist'); if (el) el.classList.add('hidden'); };
    root.addEventListener('input', e => { if (e.target.dataset && e.target.dataset.hist) this._histShow(e.target); });
    root.addEventListener('focusin', e => { if (e.target.dataset && e.target.dataset.hist) this._histShow(e.target); });
    root.addEventListener('focusout', e => {
      if (!(e.target.dataset && e.target.dataset.hist)) return;
      const to = e.relatedTarget;
      if (to && to.dataset && to.dataset.hist) return;   // moving to another number box: its own suggestions replace these
      setTimeout(hide, 120);
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') hide(); });
  },

  // ---------- RECEIVE A SET / ADD PIECES (shared piece rows) ----------
  // S.circ = "already in circulation" mode: pieces are usually sealed in a pouch, so a blank serial defaults to "sealed, read later".
  _blankRow() { return { asset: '', name: '', code: '', serial: '', etched: '', noSerial: false, unread: !!this.S.circ, qty: 1 }; },

  // One line = one instrument type from one bundle. Qty pieces share the CURE asset, engraved and etched number typed on the line;
  // "Different on each piece" splits the line into one row per piece.
  _rowsHtml() {
    return `<datalist id="inv-models">${this.D.models.map(m => `<option value="${this._h(m.name)}" label="${this._h(m.catalog_code)}"></option>`).join('')}</datalist>
      <div class="table-wrap"><table id="inv-rows"><thead><tr><th>CURE asset serial</th><th>Instrument name</th><th>Catalog code</th><th>Engraved serial</th><th>Etched serial</th><th>Qty</th><th></th></tr></thead><tbody>
      ${this.S.rows.map((r, n) => `<tr data-n="${n}">
        <td><input class="r-asset" data-hist="asset" value="${this._h(r.asset)}" placeholder="bundle no." style="width:110px;" autocomplete="off"></td>
        <td><input class="r-name" data-hist="name" list="inv-models" value="${this._h(r.name)}" placeholder="e.g. Needle Holder 8in" style="min-width:170px;" autocomplete="off"></td>
        <td><input class="r-code" value="${this._h(r.code)}" style="width:84px;"></td>
        <td><input class="r-serial" data-hist="serial" value="${this._h(r.serial)}" ${r.noSerial ? 'disabled' : ''} placeholder="${r.noSerial ? 'no serial' : (r.qty > 1 ? `same on all ${r.qty}` : (r.unread ? 'sealed' : 'as engraved'))}" style="width:130px;" autocomplete="off">
          <div style="font-size:12px;line-height:1.5;margin-top:3px;"><label style="white-space:nowrap;display:block;"><input type="checkbox" class="r-un" ${r.unread && !r.noSerial ? 'checked' : ''}> sealed, read later</label><label style="white-space:nowrap;display:block;"><input type="checkbox" class="r-ns" ${r.noSerial ? 'checked' : ''}> none printed</label></div></td>
        <td><input class="r-etched" data-hist="etched" value="${this._h(r.etched)}" placeholder="optional" style="width:100px;" autocomplete="off"></td>
        <td><input class="r-qty" type="number" min="1" max="200" value="${r.qty}" style="width:60px;"></td>
        <td style="white-space:nowrap;"><button type="button" class="btn btn-sm r-del" title="Remove this row">×</button>${r.qty > 1 ? `<button type="button" class="btn btn-sm r-split" style="margin-left:4px;" title="The ${r.qty} pieces have different numbers: make one row for each piece">Split</button>` : ''}</td></tr>`).join('')}
      </tbody></table></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;"><button type="button" class="btn btn-sm" id="inv-addrow">+ Add a row</button><button type="button" class="btn btn-sm" id="inv-paste">Paste a list from a spreadsheet</button></div>
      <div class="hint" style="margin-top:8px;max-width:760px;">One row per bundle. Qty is how many pieces the bundle has; they all share the numbers typed on the row. If each piece has its own engraved or etched number, press <strong>Split</strong> to get one row per piece. Start typing a name or a number and anything already in the system shows underneath.</div>`;
  },
  _readRows() {
    const trs = this._root().querySelectorAll('#inv-rows tbody tr');
    if (!trs.length) return;
    this.S.rows = Array.from(trs).map(tr => ({
      asset: tr.querySelector('.r-asset').value, name: tr.querySelector('.r-name').value, code: tr.querySelector('.r-code').value,
      serial: tr.querySelector('.r-serial').value, etched: tr.querySelector('.r-etched').value,
      noSerial: tr.querySelector('.r-ns').checked, unread: tr.querySelector('.r-un').checked,
      qty: Math.min(200, Math.max(1, parseInt(tr.querySelector('.r-qty').value, 10) || 1))
    }));
  },
  _wireRows(redraw) {
    const root = this._root();
    this._histBind(root);
    root.querySelector('#inv-addrow').addEventListener('click', () => { this._readRows(); this.S.rows.push(this._blankRow()); redraw(); });
    root.querySelector('#inv-paste').addEventListener('click', () => this._pasteDialog(redraw));
    root.querySelectorAll('#inv-rows tbody tr').forEach(tr => {
      tr.querySelector('.r-del').addEventListener('click', () => { this._readRows(); this.S.rows.splice(+tr.dataset.n, 1); if (!this.S.rows.length) this.S.rows.push(this._blankRow()); redraw(); });
      const split = tr.querySelector('.r-split');
      if (split) split.addEventListener('click', () => {
        this._readRows(); const n = +tr.dataset.n, r = this.S.rows[n];
        const each = []; for (let k = 0; k < r.qty; k++) each.push({ asset: r.asset, name: r.name, code: r.code, serial: '', etched: '', noSerial: false, unread: !!this.S.circ, qty: 1 });
        this.S.rows.splice(n, 1, ...each); redraw();
      });
      tr.querySelector('.r-ns').addEventListener('change', () => { this._readRows(); const r = this.S.rows[+tr.dataset.n]; if (r.noSerial) { r.serial = ''; r.unread = false; } redraw(); });
      tr.querySelector('.r-un').addEventListener('change', () => { this._readRows(); const r = this.S.rows[+tr.dataset.n]; if (r.unread) { r.serial = ''; r.noSerial = false; } redraw(); });
      tr.querySelector('.r-serial').addEventListener('input', () => { const u = tr.querySelector('.r-un'); if (tr.querySelector('.r-serial').value.trim()) u.checked = false; });
      tr.querySelector('.r-qty').addEventListener('change', () => { if ((parseInt(tr.querySelector('.r-qty').value, 10) || 0) > 200) UI.toast('At most 200 pieces on one line. Add another line for the rest.', true); this._readRows(); redraw(); });
      tr.querySelector('.r-name').addEventListener('change', () => {
        const nameEl = tr.querySelector('.r-name'), codeEl = tr.querySelector('.r-code');
        const hits = this.D.models.filter(m => m.name.toLowerCase() === nameEl.value.trim().toLowerCase());
        if (hits.length === 1 && !codeEl.value.trim() && hits[0].catalog_code) codeEl.value = hits[0].catalog_code;
      });
      tr.querySelector('.r-asset').addEventListener('change', () => {
        const b = this.D.bundleByAsset[DB._assetKey(tr.querySelector('.r-asset').value)], nameEl = tr.querySelector('.r-name'), codeEl = tr.querySelector('.r-code');
        const m = b && this.D.modelById[b.model_id];
        if (m && !nameEl.value.trim()) { nameEl.value = m.name; codeEl.value = m.catalog_code || ''; }
      });
    });
  },
  // Paste rows copied from Excel / Google Sheets. With a header row the columns are matched by their titles; without one the order is
  // CURE asset serial, name, catalog code, engraved serial, etched serial, qty.
  _pasteDialog(redraw) {
    UI.showModal(`
      <h3>Paste a list</h3>
      <div class="hint" style="margin-bottom:8px;">One line per row, copied straight from a spreadsheet. If the first line has titles (asset, name, code, serial, etched, qty) the columns are matched by title. Without titles the order is <strong>CURE asset serial, name, catalog code, engraved serial, etched serial, qty</strong>. Only the name is required.${this.S.circ ? ' Lines with no serial are entered as <strong>sealed, read later</strong>.' : ' Lines with no serial will need "sealed" or "none printed" ticked before you can save.'}</div>
      <textarea id="pst-text" rows="10" style="width:100%;font-family:monospace;" placeholder="CURE-0412&#9;Needle Holder 8in&#9;NH8&#9;77123&#9;&#9;7&#10;CURE-0413&#9;Metzenbaum Scissors&#9;&#9;&#9;E-5521&#9;1"></textarea>
      <div class="modal-actions"><button class="btn" id="pst-cancel">Cancel</button><button class="btn btn-primary" id="pst-ok">Add these rows</button></div>`);
    document.getElementById('pst-cancel').addEventListener('click', () => UI.closeModal());
    document.getElementById('pst-ok').addEventListener('click', () => {
      const lines = document.getElementById('pst-text').value.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      const split = l => (l.includes('\t') ? l.split('\t') : l.split(/[;,]/)).map(c => c.trim());
      let cols = ['asset', 'name', 'code', 'serial', 'etched', 'qty'], start = 0;
      if (lines.length && /(asset|name|instrument|serial|etch|qty|quantity|pcs|code)/i.test(lines[0]) && !/\d{3,}/.test(split(lines[0]).join(' ').replace(/cure\W*asset/ig, ''))) {
        const map = split(lines[0]).map(h => { h = h.toLowerCase();
          return /asset|bundle/.test(h) ? 'asset' : /etch|tertiary/.test(h) ? 'etched' : /engrav|serial|secondary/.test(h) ? 'serial' : /code|catalog/.test(h) ? 'code' : /qty|quantity|pcs|pieces|count/.test(h) ? 'qty' : /name|instrument|description/.test(h) ? 'name' : null; });
        if (map.includes('name')) { cols = map; start = 1; }
      }
      const rows = [];
      lines.slice(start).forEach(line => {
        const cells = split(line), g = k => { const n = cols.indexOf(k); return n >= 0 ? (cells[n] || '') : ''; };
        if (!g('name')) return;
        const qty = Math.min(200, Math.max(1, parseInt(g('qty'), 10) || 1)), serial = g('serial');
        rows.push({ asset: g('asset'), name: g('name'), code: g('code'), serial, etched: g('etched'), noSerial: false, unread: !serial && !!this.S.circ, qty });
      });
      if (!rows.length) { UI.toast('Nothing to add: paste at least one line with a name', true); return; }
      UI.closeModal();
      this._readRows();
      const keep = this.S.rows.filter(r => r.name.trim() || r.code.trim() || r.serial.trim() || r.asset.trim() || r.etched.trim());
      this.S.rows = keep.concat(rows);
      redraw();
      UI.toast(`${rows.length} row${rows.length === 1 ? '' : 's'} added`);
    });
  },

  // Returns {pieces, warnings, error}. Every row needs a name and an explicit choice about the engraved serial.
  _collectPieces() {
    this._readRows();
    const pieces = [], assetModel = {};
    for (let n = 0; n < this.S.rows.length; n++) {
      const r = this.S.rows[n], blank = !r.name.trim() && !r.code.trim() && !r.serial.trim() && !r.asset.trim() && !r.etched.trim();
      if (blank) continue;
      if (!r.name.trim()) return { error: `Row ${n + 1}: the instrument needs a name` };
      const serial = r.serial.trim(), ak = DB._assetKey(r.asset), mk = DB._modelKey(r.name, r.code);
      if (!serial && !r.noSerial && !r.unread) return { error: `Row ${n + 1} (${r.name.trim()}): enter the engraved serial, or tick "sealed, read later" or "none printed"` };
      if (ak) {
        if (assetModel[ak] && assetModel[ak] !== mk) return { error: `Row ${n + 1}: CURE asset ${ak} is used for two different instruments. One asset serial is one instrument.` };
        assetModel[ak] = mk;
        const eb = this.D.bundleByAsset[ak];
        if (eb && DB._modelKey((this.D.modelById[eb.model_id] || {}).name, (this.D.modelById[eb.model_id] || {}).catalog_code) !== mk)
          return { error: `Row ${n + 1}: CURE asset ${ak} is already registered for ${(this.D.modelById[eb.model_id] || {}).name || 'a different instrument'}` };
      }
      pieces.push({ asset: r.asset.trim(), name: r.name.trim(), code: r.code.trim(), serial: r.noSerial ? '' : serial, etched: r.etched.trim(), qty: r.qty, unread: !!(r.unread && !serial && !r.noSerial) });
    }
    if (!pieces.length) return { error: 'Add at least one piece' };
    return { pieces, warnings: this._dupWarnings(pieces) };
  },

  // Switching "new arrival / already in circulation": blank rows follow the mode (sealed by default when already in circulation).
  _blankRowsFollowMode(circ, redraw) {
    this._readRows();
    this.S.rows.forEach(r => { if (!r.name.trim() && !r.code.trim() && !r.serial.trim() && !r.noSerial) r.unread = !!circ; });
    redraw();
  },

  // The first question on every receive screen: is this a new arrival, or something that is already in circulation?
  _sourceFields(prefix, defaults) {
    let circ = false; try { circ = sessionStorage.getItem('inv_circ') === '1'; } catch (_) {}
    this.S.circ = circ;
    return `
      <div class="field field-full" data-srcf><label>What are you entering?</label>
        <div class="radio-row" id="${prefix}-mode">
          <button type="button" class="radio-chip ${circ ? '' : 'active-good'}" data-val="new">New arrival</button>
          <button type="button" class="radio-chip ${circ ? 'active-good' : ''}" data-val="circ">Already in circulation</button>
        </div>
        <div class="hint" id="${prefix}-circ-hint" style="margin-top:6px;max-width:680px;">Already in the hospital, in use or in storage. Nothing is being received today, so no date is recorded. Pieces sealed in a sterile pouch can be entered without opening them: tick <strong>sealed, read later</strong> and fill in the serial the next time the pouch is opened. Cycle counts start from today.</div></div>
      <div class="field" id="${prefix}-src-wrap" data-srcf><label>Source</label><select id="${prefix}-source">${this.NEW_SOURCES.map(x => `<option ${x === defaults.source ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
      <div class="field" data-srcf><label id="${prefix}-srcnote-label">Source details <span class="hint">donor, supplier, loaner's owner… optional</span></label><input id="${prefix}-srcnote"></div>
      <div class="field" id="${prefix}-recv-wrap" data-srcf><label>Date received</label><input type="date" id="${prefix}-recv" value="${UI.todayStr()}"></div>`;
  },
  _wireSource(prefix, onMode) {
    const row = document.getElementById(prefix + '-mode');
    const sync = () => {
      const circ = !!this.S.circ;
      row.querySelectorAll('.radio-chip').forEach(c => { c.className = 'radio-chip' + ((c.dataset.val === 'circ') === circ ? ' active-good' : ''); });
      document.getElementById(prefix + '-circ-hint').classList.toggle('hidden', !circ);
      document.getElementById(prefix + '-src-wrap').classList.toggle('hidden', circ);
      document.getElementById(prefix + '-recv-wrap').classList.toggle('hidden', circ);
      document.getElementById(prefix + '-srcnote-label').innerHTML = circ
        ? 'Where is it now? <span class="hint">e.g. CSSD sterile store, OR 2… optional</span>'
        : `Source details <span class="hint">donor, supplier, loaner's owner… optional</span>`;
    };
    row.querySelectorAll('.radio-chip').forEach(c => c.addEventListener('click', () => {
      this.S.circ = c.dataset.val === 'circ';
      try { sessionStorage.setItem('inv_circ', this.S.circ ? '1' : '0'); } catch (_) {}
      sync(); if (onMode) onMode(this.S.circ);
    }));
    sync();
    if (onMode) onMode(this.S.circ);   // apply the remembered mode to what is already on screen
  },
  _readSource(prefix) {
    if (this.S.circ) {
      return { source: 'Existing stock', source_note: document.getElementById(prefix + '-srcnote').value.trim() || null, received_on: null };
    }
    return {
      source: document.getElementById(prefix + '-source').value, source_note: document.getElementById(prefix + '-srcnote').value.trim() || null,
      received_on: document.getElementById(prefix + '-recv').value || UI.todayStr()
    };
  },

  _drawReceiveSet() {
    this._root().innerHTML = `
      ${this._back('Inventory', 'list')}
      ${this._header('Receive a set', 'A set (tray or case) with its pieces. The app assigns the set code; the manufacturer\'s case number is optional.')}
      <div class="card card-pad">
        <div class="form-grid">
          <div class="field"><label>Set name</label><input id="rs-name" placeholder="e.g. Cleft and Palate Repair Set"></div>
          <div class="field"><label>Manufacturer case number <span class="hint">optional</span></label><input id="rs-case"></div>
          <div class="field"><label>Specialty <span class="hint">optional</span></label><input id="rs-spec"></div>
          ${this._sourceFields('rs', { source: 'MSC container' })}
          <div class="field field-full"><label>Notes <span class="hint">optional</span></label><textarea id="rs-notes"></textarea></div>
        </div>
        <div class="section-title" style="margin-top:8px;">Pieces in the set</div>
        <div id="rs-rows"></div>
        <label style="display:block;margin-top:14px;"><input type="checkbox" id="rs-std" checked> Use these pieces as the set's standard list</label>
        <div class="form-actions"><button class="btn btn-primary" id="rs-save">Save set</button></div>
      </div>`;
    this._wireBack();
    const redraw = () => { document.getElementById('rs-rows').innerHTML = this._rowsHtml(); this._wireRows(redraw); };
    redraw();
    this._wireSource('rs', circ => this._blankRowsFollowMode(circ, redraw));
    document.getElementById('rs-save').addEventListener('click', e => this._saveSet(e.target));
  },

  async _saveSet(btn) {
    const name = document.getElementById('rs-name').value.trim();
    if (!name) { UI.toast('The set needs a name', true); return; }
    const c = await this._collectChecked();
    if (!c) return;
    const set = Object.assign({
      name, case_number: document.getElementById('rs-case').value.trim(), specialty: document.getElementById('rs-spec').value.trim(),
      notes: document.getElementById('rs-notes').value.trim()
    }, this._readSource('rs'));
    const std = document.getElementById('rs-std').checked;
    const who = await this._confirmFor('receive_set', 'Receive a set');
    if (!who) return;
    btn.disabled = true;
    try {
      const res = await DB.createInventorySet(set, c.pieces, std, who);
      UI.toast(`${res.set_code} saved with ${res.count} piece${res.count === 1 ? '' : 's'}`);
      await this._refresh();
      this._go('set', { setId: res.id });
    } catch (e) {
      btn.disabled = false;
      if (e.createdSet) {
        UI.toast(`The set was created as ${e.createdSet.set_code} but its pieces did not save: ${this._err(e)}. Open it and add the pieces again.`, true);
        await this._refresh();
        this._go('set', { setId: e.createdSet.id });
      } else UI.toast(this._err(e), true);
    }
  },

  _drawAddPieces() {
    const set = this.D.setById[this.S.setId];
    this._root().innerHTML = `
      ${this._back('Back to the set', 'set')}
      ${this._header('Add pieces to ' + set.name, `${this._h(set.set_code)} · each piece is logged as an additional piece of this set.`)}
      <div class="card card-pad">
        <div id="ap-rows"></div>
        <label style="display:block;margin-top:14px;"><input type="checkbox" id="ap-std" ${(this.D.tplBySet[set.id] || []).length ? 'checked' : ''}> Add them to the set's standard list too</label>
        <div class="form-actions"><button class="btn btn-primary" id="ap-save">Add to set</button></div>
      </div>`;
    this._wireBack();
    const redraw = () => { document.getElementById('ap-rows').innerHTML = this._rowsHtml(); this._wireRows(redraw); };
    redraw();
    document.getElementById('ap-save').addEventListener('click', async e => {
      const c = await this._collectChecked();
      if (!c) return;
      const std = document.getElementById('ap-std').checked;
      await this._run(e.target, 'Add pieces to a set', async who => { await DB.addPiecesToExistingSet(set, c.pieces, who, std); }, 'Pieces added', { noRefresh: true, action: 'add_pieces' })
        .then(async ok => { if (ok) { await this._refresh(); this._go('set', { setId: set.id }); } });
    });
  },

  // ---------- RECEIVE A SINGLE INSTRUMENT ----------
  _drawReceiveInstrument() {
    const sets = this.D.sets.filter(s => s.status === 'Active');
    this._root().innerHTML = `
      ${this._back('Inventory', 'list')}
      ${this._header('Receive an instrument', 'Log it with the serial engraved on it, then say where it goes.')}
      <div class="card card-pad">
        <datalist id="inv-models">${this.D.models.map(m => `<option value="${this._h(m.name)}" label="${this._h(m.catalog_code)}"></option>`).join('')}</datalist>
        <div class="form-grid">
          <div class="field"><label>CURE asset serial <span class="hint">the number CURE staff gave the bundle, optional</span></label><input id="ri-asset" data-hist="asset" autocomplete="off"></div>
          <div class="field"><label>Instrument name</label><input id="ri-name" data-hist="name" list="inv-models" placeholder="e.g. Cottle Osteotome 7mm" autocomplete="off"></div>
          <div class="field"><label>Catalog code <span class="hint">optional</span></label><input id="ri-code"></div>
          <div class="field"><label>Etched serial <span class="hint">optional</span></label><input id="ri-etched" data-hist="etched" autocomplete="off"></div>
          <div class="field field-full"><label>Engraved serial</label>
            <input id="ri-serial" data-hist="serial" placeholder="as printed on the instrument" autocomplete="off">
            <label style="display:block;margin-top:6px;"><input type="checkbox" id="ri-un"> Sealed in its pouch, serial not read yet</label>
            <label style="display:block;margin-top:6px;"><input type="checkbox" id="ri-ns"> No serial number is printed on it</label></div>
          <div class="field" id="ri-qty-wrap"><label>How many <span class="hint">they share the numbers above</span></label><input type="number" id="ri-qty" min="1" max="50" value="1"></div>
          ${this._sourceFields('ri', { source: 'Purchased locally' })}
          <div class="field field-full"><label>Notes <span class="hint">optional</span></label><input id="ri-notes"></div>
          <div class="field field-full"><label>Where does it go?</label>
            <div class="radio-row" id="ri-dest">
              <button type="button" class="radio-chip active-good" data-val="spare">Spare (individual pouch)</button>
              <button type="button" class="radio-chip" data-val="loose">Unsterile storage, not in a set</button>
              <button type="button" class="radio-chip" data-val="set">Into an existing set</button>
            </div></div>
          <div class="field field-full hidden" id="ri-set-wrap">
            <label>Which set</label><select id="ri-set"><option value="">Choose a set…</option>${sets.map(s => `<option value="${s.id}">${this._h(s.set_code)} · ${this._h(s.name)}</option>`).join('')}</select>
            <div class="radio-row" id="ri-reason" style="margin-top:8px;">
              <button type="button" class="radio-chip active-good" data-val="additional">Additional piece</button>
              <button type="button" class="radio-chip" data-val="replacement">Replaces a piece</button>
            </div>
            <div class="hidden" id="ri-repl-wrap" style="margin-top:8px;"><label>Which piece does it replace?</label><select id="ri-repl"></select>
              <div class="hint">The replaced piece leaves the set and goes to unsterile storage. Open it afterwards to report it missing or request a discard.</div></div>
          </div>
        </div>
        <div class="form-actions"><button class="btn btn-primary" id="ri-save">Save</button></div>
      </div>`;
    this._wireBack();
    const root = this._root();
    this._histBind(root);
    let dest = 'spare', reason = 'additional';
    const chips = (id, cb) => { const row = root.querySelector(id); row.querySelectorAll('.radio-chip').forEach(c => c.addEventListener('click', () => { row.querySelectorAll('.radio-chip').forEach(x => x.className = 'radio-chip'); c.className = 'radio-chip active-good'; cb(c.dataset.val); sync(); })); };
    const nsEl = root.querySelector('#ri-ns'), unEl = root.querySelector('#ri-un'), serialEl = root.querySelector('#ri-serial'), qtyWrap = root.querySelector('#ri-qty-wrap'), qtyEl = root.querySelector('#ri-qty');
    const fillRepl = () => {
      const sid = root.querySelector('#ri-set').value, sel = root.querySelector('#ri-repl');
      sel.innerHTML = '<option value="">Choose the piece…</option>' + (this.D.bySet[sid] || []).map(i => `<option value="${i.id}">${this._h(i.internal_code)} · ${this._h(this._name(i))}${i.manufacturer_serial ? ' · ' + this._h(i.manufacturer_serial) : ''}</option>`).join('');
    };
    const sync = () => {
      serialEl.disabled = nsEl.checked; if (nsEl.checked) { serialEl.value = ''; unEl.checked = false; }
      qtyWrap.classList.toggle('hidden', dest === 'set' && reason === 'replacement');
      if (dest === 'set' && reason === 'replacement') qtyEl.value = 1;
      root.querySelector('#ri-set-wrap').classList.toggle('hidden', dest !== 'set');
      root.querySelector('#ri-repl-wrap').classList.toggle('hidden', !(dest === 'set' && reason === 'replacement'));
    };
    chips('#ri-dest', v => { dest = v; }); chips('#ri-reason', v => { reason = v; });
    nsEl.addEventListener('change', sync);
    unEl.addEventListener('change', () => { if (unEl.checked) { nsEl.checked = false; serialEl.value = ''; } sync(); });
    serialEl.addEventListener('input', () => { if (serialEl.value.trim()) unEl.checked = false; sync(); });
    root.querySelector('#ri-set').addEventListener('change', fillRepl);
    root.querySelector('#ri-name').addEventListener('change', () => {
      const hits = this.D.models.filter(m => m.name.toLowerCase() === root.querySelector('#ri-name').value.trim().toLowerCase());
      if (hits.length === 1 && !root.querySelector('#ri-code').value.trim() && hits[0].catalog_code) root.querySelector('#ri-code').value = hits[0].catalog_code;
    });
    sync();
    this._wireSource('ri', circ => { if (!serialEl.value.trim() && !nsEl.checked) unEl.checked = !!circ; sync(); });
    const pre = this.S.prefill; this.S.prefill = null;      // "Replace this piece" lands here with the set and the old piece filled in
    if (pre && pre.setId && pre.replacesId) {
      root.querySelector('#ri-dest [data-val="set"]').click();
      root.querySelector('#ri-set').value = pre.setId; fillRepl();
      root.querySelector('#ri-reason [data-val="replacement"]').click();
      root.querySelector('#ri-repl').value = pre.replacesId;
    }
    root.querySelector('#ri-save').addEventListener('click', async e => {
      const name = root.querySelector('#ri-name').value.trim(), code = root.querySelector('#ri-code').value.trim();
      const serial = serialEl.value.trim(), noSerial = nsEl.checked, unread = unEl.checked && !serial && !noSerial;
      const qty = Math.min(200, Math.max(1, parseInt(qtyEl.value, 10) || 1));
      const asset = root.querySelector('#ri-asset').value.trim(), etched = root.querySelector('#ri-etched').value.trim();
      if (!name) { UI.toast('The instrument needs a name', true); return; }
      if (!serial && !noSerial && !unread) { UI.toast('Enter the engraved serial, or tick "Sealed in its pouch" or "No serial number is printed on it"', true); return; }
      const eb = asset && this.D.bundleByAsset[DB._assetKey(asset)], mkey = DB._modelKey(name, code);
      if (eb && DB._modelKey((this.D.modelById[eb.model_id] || {}).name, (this.D.modelById[eb.model_id] || {}).catalog_code) !== mkey) {
        UI.toast(`CURE asset ${eb.asset_serial} is already registered for ${(this.D.modelById[eb.model_id] || {}).name || 'a different instrument'}`, true); return;
      }
      const warn = this._dupWarnings([{ name, code, asset, serial, etched }]);
      if (warn.length && !(await this._confirmWarnings(warn))) return;
      let d = { type: dest };
      if (dest === 'set') {
        d = { type: 'set', setId: root.querySelector('#ri-set').value, reason, replacesId: reason === 'replacement' ? root.querySelector('#ri-repl').value : null };
        if (!d.setId) { UI.toast('Choose the set it goes into', true); return; }
        if (reason === 'replacement' && !d.replacesId) { UI.toast('Choose the piece it replaces', true); return; }
      }
      const f = Object.assign({ name, code, asset, serial, etched, qty, unread, notes: root.querySelector('#ri-notes').value.trim() }, this._readSource('ri'));
      const ok = await this._run(e.target, 'Receive an instrument', who => DB.receiveInstruments(f, d, who), `${qty} instrument${qty === 1 ? '' : 's'} saved`, { noRefresh: true, action: (d.type === 'set' && d.reason === 'replacement') ? 'replace' : 'receive_instrument' });
      if (ok) { await this._refresh(); if (d.type === 'set') this._go('set', { setId: d.setId }); }
    });
  },

  // ---------- RECEIVE SEVERAL INSTRUMENTS (bulk entry: existing pouched stock, or a delivery) ----------
  _drawReceiveMany() {
    const D = this.D, canLoose = this._meCan('receive_instrument'), canSet = this._meCan('add_pieces') && D.sets.some(x => x.status === 'Active');
    const dests = [];
    if (canLoose) dests.push(['spare', 'Spare (individual pouch)'], ['loose', 'Unsterile storage']);
    if (canSet) dests.push(['set', 'Into an existing set']);
    let dest = dests.length ? dests[0][0] : 'spare';
    this._root().innerHTML = `
      ${this._back('Inventory', 'list')}
      ${this._header('Receive instruments', 'One or many: a delivery, or stock that is already in circulation. Type the rows or paste them from a spreadsheet. Each instrument gets its own code. To replace a broken piece in a set, open the piece and choose Replace this piece.')}
      <div class="card card-pad">
        <div class="form-grid">
          <div class="field field-full"><label>Where do they go?</label>
            <div class="radio-row" id="rx-dest">${dests.map(([v, l], n) => `<button type="button" class="radio-chip ${n === 0 ? 'active-good' : ''}" data-val="${v}">${l}</button>`).join('')}</div></div>
          <div class="field field-full hidden" id="rx-set-wrap"><label>Which set?</label>
            <select id="rx-set"><option value="">Choose the set…</option>${D.sets.filter(x => x.status === 'Active').map(x => `<option value="${x.id}">${this._h(x.set_code)} · ${this._h(x.name)}</option>`).join('')}</select>
            <div class="hint" style="margin-top:4px;">They take the set's source and date. Each is logged as an additional piece of the set.</div>
            <label style="display:block;margin-top:8px;"><input type="checkbox" id="rx-std"> Add them to the set's standard list too</label></div>
          ${this._sourceFields('rx', { source: 'Purchased locally' })}
        </div>
        <div class="section-title" style="margin-top:8px;">Instruments</div>
        <div id="rx-rows"></div>
        <div class="form-actions"><button class="btn btn-primary" id="rx-save">Save all</button></div>
      </div>`;
    this._wireBack();
    const root = this._root(), redraw = () => { document.getElementById('rx-rows').innerHTML = this._rowsHtml(); this._wireRows(redraw); };
    redraw();
    this._wireSource('rx', circ => this._blankRowsFollowMode(circ, redraw));
    const showSrc = () => root.querySelectorAll('[data-srcf]').forEach(el => { el.style.display = dest === 'set' ? 'none' : ''; });
    const row = document.getElementById('rx-dest');
    const setChange = () => {
      const set = D.setById[document.getElementById('rx-set').value];
      this.S.circ = !!set && set.source === 'Existing stock';   // new pieces follow the set they join
      this._blankRowsFollowMode(this.S.circ, redraw);
    };
    row.querySelectorAll('.radio-chip').forEach(c => c.addEventListener('click', () => {
      row.querySelectorAll('.radio-chip').forEach(x => x.className = 'radio-chip'); c.className = 'radio-chip active-good'; dest = c.dataset.val;
      document.getElementById('rx-set-wrap').classList.toggle('hidden', dest !== 'set'); showSrc();
      if (dest === 'set') setChange();
      else { try { this.S.circ = sessionStorage.getItem('inv_circ') === '1'; } catch (_) {} this._blankRowsFollowMode(this.S.circ, redraw); }
    }));
    document.getElementById('rx-set').addEventListener('change', setChange);
    document.getElementById('rx-save').addEventListener('click', async e => {
      const set = dest === 'set' ? D.setById[document.getElementById('rx-set').value] : null;
      if (dest === 'set' && !set) { UI.toast('Choose the set these go into', true); return; }
      if (!dests.length) { UI.toast('You do not have permission to receive instruments', true); return; }
      const c = await this._collectChecked();
      if (!c) return;
      const total = c.pieces.reduce((n, p) => n + p.qty, 0), msg = `${total} instrument${total === 1 ? '' : 's'} saved`;
      let ok;
      if (set) {
        const std = document.getElementById('rx-std').checked;
        ok = await this._run(e.target, 'Add pieces to a set', async who => { await DB.addPiecesToExistingSet(set, c.pieces, who, std); }, msg, { noRefresh: true, action: 'add_pieces' });
        if (ok) { await this._refresh(); this._go('set', { setId: set.id }); }
        return;
      }
      const src = this._readSource('rx');
      ok = await this._run(e.target, 'Receive instruments', who => DB.receiveManyInstruments(c.pieces, { type: dest }, src, who), msg, { noRefresh: true, action: 'receive_instrument' });
      if (ok) { await this._refresh(); this.S.tab = 'catalog'; this.S.q = ''; this.S.sq = ''; this._go('list'); }
    });
  },

  // ---------- ULTRASONIC LOAD ----------
  async _drawUltrasonic() {
    let machines = [];
    try { machines = (await DB.listMachines('facility_equipment')).filter(m => /ultrasonic/i.test((m.label || '') + ' ' + m.machine_id)); } catch (_) {}
    this._root().innerHTML = `
      ${this._back('Inventory', 'list')}
      ${this._header('Ultrasonic load', 'One entry per run. Add every set and every loose instrument that went in; each piece gets the cleaning in its history.')}
      <div class="card card-pad" style="margin-bottom:16px;">
        <div class="form-grid">
          <div class="field"><label>Machine</label><select id="ul-machine">${machines.length ? machines.map(m => `<option value="${this._h(m.machine_id)}">${this._h(m.machine_id)} · ${this._h(m.label || '')}</option>`).join('') : '<option value="">(no ultrasonic machine set up)</option>'}</select></div>
          <div class="field"><label>Minutes <span class="hint">optional</span></label><input type="number" id="ul-min" min="1"></div>
          <div class="field"><label>Temperature °C <span class="hint">optional</span></label><input type="number" id="ul-temp" step="0.1"></div>
          <div class="field"><label>Solution <span class="hint">optional</span></label><input id="ul-sol" placeholder="e.g. enzymatic detergent"></div>
          <div class="field field-full"><label>Remarks <span class="hint">optional</span></label><input id="ul-rem"></div>
          <div class="field field-full"><label>Add to the load</label>
            <input id="ul-find" placeholder="Search a set or an instrument (code, name, serial)…" autocomplete="off">
            <div id="ul-hits" style="margin-top:6px;display:flex;flex-direction:column;gap:4px;"></div></div>
          <div class="field field-full"><label>In this load <span class="count" id="ul-count">0</span></label><div id="ul-chosen" class="radio-row"></div></div>
        </div>
        <div class="form-actions"><button class="btn btn-primary" id="ul-save">Save load</button></div>
      </div>
      <div class="section-title">Recent loads</div>
      <div id="ul-recent" class="card card-pad">Loading…</div>`;
    this._wireBack();
    const root = this._root(), D = this.D;
    const drawChosen = () => {
      root.querySelector('#ul-count').textContent = this.S.ultra.length;
      root.querySelector('#ul-chosen').innerHTML = this.S.ultra.length ? this.S.ultra.map((c, n) => {
        const label = c.kind === 'set' ? (D.setById[c.id] ? `${D.setById[c.id].set_code} · ${D.setById[c.id].name} (${(D.bySet[c.id] || []).length} pcs)` : 'set')
          : (D.instById[c.id] ? `${D.instById[c.id].internal_code} · ${this._name(D.instById[c.id])}` : 'instrument');
        return `<button type="button" class="radio-chip active-good" data-rm="${n}">${this._h(label)} ✕</button>`;
      }).join('') : '<span class="hint">Nothing added yet.</span>';
      root.querySelectorAll('[data-rm]').forEach(b => b.addEventListener('click', () => { this.S.ultra.splice(+b.dataset.rm, 1); drawChosen(); }));
    };
    const find = root.querySelector('#ul-find'), hits = root.querySelector('#ul-hits');
    const have = (kind, id) => this.S.ultra.some(c => c.kind === kind && c.id === id);
    find.addEventListener('input', () => {
      const q = find.value.trim().toLowerCase();
      if (q.length < 2) { hits.innerHTML = ''; return; }
      const sets = D.sets.filter(s => s.status === 'Active' && !have('set', s.id) && [s.set_code, s.name, s.manufacturer_case_number].join(' ').toLowerCase().includes(q)).slice(0, 5);
      const insts = D.instruments.filter(i => this._active(i) && i.status !== 'Discard pending' && !have('instrument', i.id) && [i.internal_code, this._name(i), i.manufacturer_serial, this._code(i)].join(' ').toLowerCase().includes(q)).slice(0, 6);
      hits.innerHTML = sets.map(s => `<button type="button" class="btn btn-sm" style="text-align:left;" data-add="set:${s.id}">Set · ${this._h(s.set_code)} · ${this._h(s.name)}</button>`).join('')
        + insts.map(i => `<button type="button" class="btn btn-sm" style="text-align:left;" data-add="instrument:${i.id}">${this._h(i.internal_code)} · ${this._h(this._name(i))}${i.manufacturer_serial ? ' · ' + this._h(i.manufacturer_serial) : ''} · ${this._h(this._where(i))}</button>`).join('')
        || '';
      if (!sets.length && !insts.length) hits.innerHTML = '<div class="hint">Nothing matches.</div>';
      hits.querySelectorAll('[data-add]').forEach(b => b.addEventListener('click', () => {
        const [kind, id] = b.dataset.add.split(':'); this.S.ultra.push({ kind, id }); find.value = ''; hits.innerHTML = ''; drawChosen();
      }));
    });
    drawChosen();
    root.querySelector('#ul-save').addEventListener('click', async e => {
      if (!this.S.ultra.length) { UI.toast('Add at least one set or instrument', true); return; }
      const machine = root.querySelector('#ul-machine').value;
      const load = {
        machine_id: machine || null, duration_minutes: parseInt(root.querySelector('#ul-min').value, 10) || null,
        temperature_c: root.querySelector('#ul-temp').value === '' ? null : Number(root.querySelector('#ul-temp').value),
        solution: root.querySelector('#ul-sol').value.trim() || null, remarks: root.querySelector('#ul-rem').value.trim() || null
      };
      const items = this.S.ultra.map(c => c.kind === 'set' ? { set_id: c.id } : { instrument_id: c.id });
      const who = await this._confirmAny('Log an ultrasonic load');
      if (!who) return;
      e.target.disabled = true;
      try {
        const r = await DB.addUltrasonicLoad(Object.assign(load, { staff_id: who.id, staff_name: who.name }), items);
        UI.writeResultToast(r, `Load ${r.serial_number} saved`);
        this.S.ultra = [];
        await this._refresh();
        this._go('list');
      } catch (err) { e.target.disabled = false; UI.toast(this._err(err), true); }
    });
    try {
      const loads = await DB.listUltrasonicLoads(15);
      const el = document.getElementById('ul-recent');
      if (!el) return;
      el.innerHTML = loads.length ? loads.map((l, i) => `<div style="padding:9px 0;${i ? 'border-top:1px solid var(--line);' : ''}">
        <strong>${this._h(l.serial_number)}</strong> · ${this._h(l.machine_id || 'no machine')} · ${(l.ultrasonic_load_items || []).length} item${(l.ultrasonic_load_items || []).length === 1 ? '' : 's'}
        ${l.duration_minutes ? ` · ${l.duration_minutes} min` : ''}${l.temperature_c != null ? ` · ${l.temperature_c}°C` : ''}${l.solution ? ' · ' + this._h(l.solution) : ''}
        <div class="hint">${this._h(l.staff_name)} · ${UI.fmtDateTime(l.created_at)}</div></div>`).join('') : '<div class="hint">No loads logged yet.</div>';
    } catch (_) { const el = document.getElementById('ul-recent'); if (el) el.innerHTML = '<div class="hint">Could not load recent loads.</div>'; }
  },

  // ---------- DISCARD REQUESTS (superuser decides; never the requester) ----------
  _drawDiscards() {
    const D = this.D, me = Auth.currentStaff, isSuper = this._meIsSuper();
    this._root().innerHTML = `
      ${this._back('Inventory', 'list')}
      ${this._header('Discard requests', 'A discard only takes effect when a superuser other than the person who asked approves it.')}
      ${D.requests.length ? D.requests.map(r => {
        const i = D.instById[r.instrument_id];
        return `<div class="card card-pad" style="margin-bottom:10px;">
          <strong>${i ? this._h(i.internal_code + ' · ' + this._name(i)) : 'Instrument'}</strong> ${i ? this._statusBadge(i.status) : ''}
          <div style="margin:6px 0;">${this._h(r.reason)}</div>
          <div class="hint">Requested by ${this._h(r.requested_by_name)} · ${UI.fmtDateTime(r.requested_at)}</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;">
            <button class="btn btn-sm" data-open="${r.instrument_id}">Open instrument</button>
            ${isSuper ? `<button class="btn btn-primary btn-sm" data-approve="${r.id}">Approve</button><button class="btn btn-sm" data-reject="${r.id}">Reject</button>` : ''}
          </div></div>`;
      }).join('') : '<div class="card card-pad empty-state">No discard requests waiting.</div>'}
      ${!isSuper && D.requests.length ? '<div class="hint">Only a superuser can approve or reject.</div>' : ''}`;
    this._wireBack();
    const root = this._root();
    root.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => this._go('instrument', { instId: b.dataset.open })));
    const decide = (approve) => (ev) => {
      const req = D.requests.find(r => r.id === ev.currentTarget.dataset[approve ? 'approve' : 'reject']);
      const i = D.instById[req.instrument_id];
      UI.showModal(`
        <h3>${approve ? 'Approve' : 'Reject'} the discard of ${this._h(i ? i.internal_code : 'this instrument')}</h3>
        <div class="field"><label>Note <span class="hint">optional</span></label><textarea id="dd-note" rows="2"></textarea></div>
        <div class="modal-actions"><button class="btn" id="dd-cancel">Cancel</button><button class="btn ${approve ? 'btn-danger' : 'btn-primary'}" id="dd-ok">${approve ? 'Approve discard' : 'Reject'}</button></div>`);
      document.getElementById('dd-cancel').addEventListener('click', () => UI.closeModal());
      document.getElementById('dd-ok').addEventListener('click', async () => {
        const note = document.getElementById('dd-note').value.trim();
        UI.closeModal();
        const r = await AuditLog.superuserAction(approve ? 'Approve a discard' : 'Reject a discard', {
          action: approve ? 'inventory.discard_approve' : 'inventory.discard_reject', targetType: 'instrument', targetId: req.instrument_id,
          targetLabel: i ? `${i.internal_code} ${this._name(i)}` : null, reason: note || null, details: { request: req.id, requested_by: req.requested_by_name }
        }, who => DB.decideDiscard(req, approve, note, who), {
          filter: s => s.id !== req.requested_by_id,
          hint: `${req.requested_by_name} asked for this discard, so a different superuser has to decide it.`,
          emptyMessage: 'No other superuser is available to decide this request'
        });
        if (r && r.ok) { UI.toast(approve ? 'Discard approved' : 'Discard rejected'); await this._refresh(); if (this.D.requests.length) this._go('discards'); else this._go('list'); }
      });
    };
    root.querySelectorAll('[data-approve]').forEach(b => b.addEventListener('click', decide(true)));
    root.querySelectorAll('[data-reject]').forEach(b => b.addEventListener('click', decide(false)));
  }
};
