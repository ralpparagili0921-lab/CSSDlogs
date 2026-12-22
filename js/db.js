// ============================================================
// DB — all Supabase reads/writes live here.
// ============================================================

const supabaseClient = window.supabase.createClient(
  window.APP_CONFIG.SUPABASE_URL,
  window.APP_CONFIG.SUPABASE_ANON_KEY
);

// Read-through cache for reference data forms need to render at all —
// staff (the login screen itself) and machines (Equipment/Cycle Log/QA
// dropdowns). On a successful fetch, cache the result; on failure (offline),
// fall back to the last-known copy instead of leaving the screen blank.
// This is deliberately NOT a full local mirror of every table — see
// backlog item #11's scope note in js/offline-queue.js.
function cacheReadThrough(cacheKey, fetchFn) {
  return fetchFn().then(data => {
    try { localStorage.setItem(cacheKey, JSON.stringify(data)); } catch (e) {}
    return data;
  }).catch(err => {
    try {
      const cached = localStorage.getItem(cacheKey);
      if (cached) return JSON.parse(cached);
    } catch (e) {}
    throw err;
  });
}

// crypto.randomUUID() requires a secure context (HTTPS or localhost) —
// falls back to a manual v4 UUID for any other testing context (e.g.
// opening index.html directly via file://) where it's unavailable.
function generateUUID() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.random() * 16 | 0;
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
  });
}

const DB = {
  // ---------- DTR RECORDS (GreatDay monthly attendance import) ----------
  async replaceDtrRecords(records, from, to) {
    // Delete-then-insert for the covered date range, so re-uploading the
    // same month after fixing a mismatch replaces cleanly rather than
    // duplicating.
    const { error: delError } = await supabaseClient.from('dtr_records').delete().gte('log_date', from).lte('log_date', to);
    if (delError) throw delError;
    if (records.length === 0) return { inserted: 0 };
    const { error: insError, count } = await supabaseClient.from('dtr_records').insert(records, { count: 'exact' });
    if (insError) throw insError;
    return { inserted: count || records.length };
  },
  async listDtrRecords({ from, to } = {}) {
    let q = supabaseClient.from('dtr_records').select('*');
    if (from) q = q.gte('log_date', from);
    if (to) q = q.lte('log_date', to);
    const { data, error } = await q;
    if (error) throw error;
    return data;
  },

  // ---------- ERROR REPORTS ----------
  async reportError(entry) {
    // Direct call, not through the offline queue — if the app itself is
    // in enough trouble to be reporting an error, queuing it behind
    // everything else risks losing it. If this fails too (e.g. genuinely
    // offline), that's handled by the caller showing a plain toast instead.
    const { error } = await supabaseClient.from('error_reports').insert(entry);
    if (error) throw error;
  },
  async listErrorReports() {
    const { data, error } = await supabaseClient.from('error_reports').select('*').order('created_at', { ascending: false });
    if (error) throw error;
    return data;
  },
  async updateErrorReport(id, fields) {
    return OfflineQueue.submit('update', 'error_reports', fields, id);
  },

  // Shared serial-number generator — e.g. "EQ-0001", "QA-0047". Looks up
  // the highest existing number for this table/column/prefix and returns
  // the next one, zero-padded to 4 digits. NOTE: this is a read-then-write
  // pattern, not an atomic DB sequence — with this app's realistic usage
  // (a handful of staff, not high-concurrency simultaneous submissions),
  // the collision risk is low, but it's not impossible. If two entries
  // ever do land with the same number, that's what to know why.
  async generateSerialNumber(table, column, prefix) {
    const { data, error } = await supabaseClient.from(table).select(column).ilike(column, `${prefix}-%`).order(column, { ascending: false }).limit(1);
    if (error) {
      // No connection: hand out a provisional number so the entry can still be
      // saved on this device. OfflineQueue swaps in the real next number when
      // the entry syncs (so two offline devices can't clash).
      if (OfflineQueue.isLikelyNetworkError(error)) {
        return `${prefix}-PENDING-${generateUUID().slice(0, 8).toUpperCase()}`;
      }
      throw error;
    }
    let next = 1;
    if (data && data.length && data[0][column]) {
      const match = data[0][column].match(/-(\d+)$/);
      if (match) next = parseInt(match[1], 10) + 1;
    }
    return `${prefix}-${String(next).padStart(4, '0')}`;
  },


  // ---------- INSTRUMENT MASTER INVENTORY ----------
  // Sets, instruments and their history. These are written online only (a
  // multi-step save with database-assigned codes does not suit the offline
  // queue); every method throws on failure so the screen can say so. The
  // database applies each event to the instrument (see migration_inventory_1.sql),
  // so state is only ever changed by inserting an event, never by editing status.
  async _fetchAll(makeQuery) {
    const size = 1000, out = [];
    for (let from = 0; ; from += size) {
      const { data, error } = await makeQuery().range(from, from + size - 1);
      if (error) throw error;
      out.push(...data);
      if (data.length < size) break;
    }
    return out;
  },
  async listInventoryEditors() {
    const { data, error } = await supabaseClient.from('inventory_editors').select('staff_id');
    if (error) throw error;
    return data.map(r => r.staff_id);
  },
  // Who may do what in the inventory (set in Admin > Inventory privileges). {} = every action at its default.
  async getInventoryPermissions() {
    const m = await this.getAppMeta();
    return (m && m.inventory_permissions) || {};
  },
  async setInventoryPermissions(perms) {
    const { error } = await supabaseClient.from('app_meta').update({ inventory_permissions: perms }).eq('id', 1);
    if (error) throw error;
  },
  async setInventoryEditor(staffId, on, grantedBy) {
    const q = on
      ? supabaseClient.from('inventory_editors').upsert({ staff_id: staffId, granted_by: grantedBy }, { onConflict: 'staff_id' })
      : supabaseClient.from('inventory_editors').delete().eq('staff_id', staffId);
    const { error } = await q;
    if (error) throw error;
  },
  listInstrumentModels() {
    return this._fetchAll(() => supabaseClient.from('instrument_models').select('*').order('name').order('id'));
  },
  listInstrumentSets() {
    return this._fetchAll(() => supabaseClient.from('instrument_sets').select('*').order('set_code').order('id'));
  },
  listInstrumentsAll() {
    return this._fetchAll(() => supabaseClient.from('instruments')
      .select('*, instrument_models(name,catalog_code)')
      .order('internal_code').order('id'));
  },
  // Bundles (a group of pieces of one model that arrived under one CURE asset serial). [] until migration_inventory_6 is run.
  async listInstrumentBundles() {
    try { return await this._fetchAll(() => supabaseClient.from('instrument_bundles').select('*').order('asset_serial').order('id')); }
    catch (e) { if (e && (e.code === '42P01' || e.code === 'PGRST205' || /schema cache|does not exist/i.test(e.message || ''))) return []; throw e; }
  },
  listSetTemplates() {
    return this._fetchAll(() => supabaseClient.from('instrument_set_template').select('set_id,model_id,qty_expected').order('set_id').order('model_id'));
  },
  async listInstrumentEvents({ instrumentId, setId, limit = 80 }) {
    let q = supabaseClient.from('instrument_events').select('*').order('created_at', { ascending: false }).limit(limit);
    if (instrumentId) q = q.eq('instrument_id', instrumentId);
    else if (setId) q = q.eq('set_id', setId);
    const { data, error } = await q;
    if (error) throw error;
    return data;
  },
  async listDiscardRequests(status) {
    let q = supabaseClient.from('instrument_discard_requests').select('*').order('requested_at', { ascending: false });
    if (status) q = q.eq('status', status);
    const { data, error } = await q;
    if (error) throw error;
    return data;
  },
  _modelKey(name, code) { return String(name || '').trim().toLowerCase() + '|' + String(code || '').trim().toLowerCase(); },
  // Finds or creates the catalog entry for each {name, code}; returns {key: id}.
  async _ensureModels(items, who, specialty) {
    const existing = await this.listInstrumentModels();
    const map = {};
    existing.forEach(m => { map[this._modelKey(m.name, m.catalog_code)] = m.id; });
    const toAdd = {};
    items.forEach(it => {
      const k = this._modelKey(it.name, it.code);
      if (!map[k] && !toAdd[k]) toAdd[k] = { name: String(it.name).trim(), catalog_code: String(it.code || '').trim() || null, specialty: specialty || null, created_by: who.name };
    });
    const rows = Object.values(toAdd);
    if (rows.length) {
      const { data, error } = await supabaseClient.from('instrument_models').insert(rows).select('id,name,catalog_code');
      if (error) throw error;
      data.forEach(m => { map[this._modelKey(m.name, m.catalog_code)] = m.id; });
    }
    return map;
  },
  async _insertChunks(table, rows, size = 200) {
    for (let i = 0; i < rows.length; i += size) {
      const { error } = await supabaseClient.from(table).insert(rows.slice(i, i + size));
      if (error) throw error;
    }
  },
  _assetKey(a) { return String(a || '').trim().toUpperCase(); },
  // Finds or creates one bundle per distinct CURE asset serial in the pieces. Returns {ASSET: bundle_id}.
  // An asset serial that already exists must belong to the same instrument model, and the pieces join that bundle.
  async _ensureBundles(pieces, modelIds, src, who) {
    const want = {};
    pieces.forEach(p => {
      const a = this._assetKey(p.asset); if (!a) return;
      const mid = modelIds[this._modelKey(p.name, p.code)];
      const w = want[a] = want[a] || { model_id: mid, qty: 0, name: p.name };
      if (w.model_id !== mid) throw new Error(`CURE asset ${a} is used for two different instruments (${w.name} and ${p.name}). One asset serial is one instrument.`);
      w.qty += Math.max(1, parseInt(p.qty, 10) || 1);
    });
    const keys = Object.keys(want), map = {};
    if (!keys.length) return map;
    const existing = (await this.listInstrumentBundles()).filter(b => keys.includes(this._assetKey(b.asset_serial)));
    existing.forEach(b => {
      const w = want[this._assetKey(b.asset_serial)];
      if (b.model_id !== w.model_id) throw new Error(`CURE asset ${b.asset_serial} is already registered for a different instrument.`);
      map[this._assetKey(b.asset_serial)] = b.id;
    });
    // pieces joining an existing bundle: the count of pieces received grows with them
    for (const b of existing) {
      if (!b.pieces_expected) continue;
      const { error } = await supabaseClient.from('instrument_bundles').update({ pieces_expected: b.pieces_expected + want[this._assetKey(b.asset_serial)].qty }).eq('id', b.id);
      if (error) throw error;
    }
    const rows = keys.filter(k => !map[k]).map(k => ({
      id: generateUUID(), asset_serial: k, model_id: want[k].model_id, pieces_expected: want[k].qty,
      source: (src && src.source) || null, source_note: (src && src.source_note) || null, received_on: (src && src.received_on) || null,
      created_by: who.name, created_by_id: who.id
    }));
    if (rows.length) { await this._insertChunks('instrument_bundles', rows); rows.forEach(r => { map[r.asset_serial] = r.id; }); }
    return map;
  },
  // Finds or creates the bundle for one CURE asset serial (used when a piece that has none is given one).
  async ensureBundleFor(modelId, asset, src, who) {
    const key = this._modelKey('?', ''), map = await this._ensureBundles([{ asset, name: '?', code: '', qty: 1 }], { [key]: modelId }, src, who);
    return map[this._assetKey(asset)];
  },
  // The instruments rows for one entry line (qty pieces share the asset, engraved and etched number typed on the line).
  // New columns are only sent when used, so plain entry keeps working before migration_inventory_6 is run.
  _pieceRows(p, modelId, bundleMap, extra) {
    const n = Math.max(1, parseInt(p.qty, 10) || 1), serial = String(p.serial || '').trim(), etched = String(p.etched || '').trim();
    const bid = bundleMap[this._assetKey(p.asset)], out = [];
    for (let i = 0; i < n; i++) {
      out.push({
        id: generateUUID(), model_id: modelId, manufacturer_serial: serial || null, notes: p.notes || null,
        ...(etched ? { etched_serial: etched } : {}),
        ...(bid ? { bundle_id: bid } : {}),
        ...(p.unread && !serial ? { serial_unread: true } : {}),   // sealed in a pouch: read when next opened
        ...extra
      });
    }
    return out;
  },
  // pieces: [{name, code, asset, serial, etched, qty, unread}] -> instruments + 'added_to_set' events.
  async _addPiecesToSet(setId, pieces, src, who, reason, specialty) {
    const ids = await this._ensureModels(pieces.map(p => ({ name: p.name, code: p.code })), who, specialty);
    const bundles = await this._ensureBundles(pieces, ids, src, who);
    const rows = [], events = [];
    pieces.forEach(p => {
      this._pieceRows(p, ids[this._modelKey(p.name, p.code)], bundles, {
        source: src.source, source_note: src.source_note || null, received_on: src.received_on || null, created_by: who.name, created_by_id: who.id
      }).forEach(r => {
        rows.push(r);
        events.push({ instrument_id: r.id, set_id: setId, event_type: 'added_to_set', to_set_id: setId, add_reason: reason, actor_id: who.id, actor_name: who.name });
      });
    });
    await this._insertChunks('instruments', rows);
    await this._insertChunks('instrument_events', events);
    return { count: rows.length, modelIds: ids };
  },
  async createInventorySet(set, pieces, useAsStandard, who) {
    const { data: created, error } = await supabaseClient.from('instrument_sets').insert({
      name: set.name, manufacturer_case_number: set.case_number || null, specialty: set.specialty || null,
      source: set.source, source_note: set.source_note || null, received_on: set.received_on || null,
      notes: set.notes || null, created_by: who.name, created_by_id: who.id
    }).select('id,set_code').single();
    if (error) throw error;
    try {
      const res = await this._addPiecesToSet(created.id, pieces, set, who, 'initial', set.specialty);
      if (useAsStandard) {
        const counts = {};
        pieces.forEach(p => {
          const mid = res.modelIds[this._modelKey(p.name, p.code)];
          counts[mid] = (counts[mid] || 0) + Math.max(1, parseInt(p.qty, 10) || 1);
        });
        const rows = Object.keys(counts).map(mid => ({ set_id: created.id, model_id: mid, qty_expected: counts[mid] }));
        if (rows.length) await this._insertChunks('instrument_set_template', rows);
      }
      return { id: created.id, set_code: created.set_code, count: res.count };
    } catch (e) { e.createdSet = created; throw e; }
  },
  // Adds pieces to an existing set (more pieces for a set that is still being counted in).
  async addPiecesToExistingSet(setRow, pieces, who, addToStandard) {
    const res = await this._addPiecesToSet(setRow.id, pieces, { source: setRow.source, source_note: setRow.source_note, received_on: setRow.received_on }, who, 'additional', setRow.specialty);
    if (addToStandard) {
      const counts = {};
      pieces.forEach(p => { const mid = res.modelIds[this._modelKey(p.name, p.code)]; counts[mid] = (counts[mid] || 0) + Math.max(1, parseInt(p.qty, 10) || 1); });
      const { data: cur, error } = await supabaseClient.from('instrument_set_template').select('model_id,qty_expected').eq('set_id', setRow.id);
      if (error) throw error;
      const have = {}; (cur || []).forEach(r => { have[r.model_id] = r.qty_expected; });
      const rows = Object.keys(counts).map(mid => ({ set_id: setRow.id, model_id: mid, qty_expected: (have[mid] || 0) + counts[mid] }));
      const { error: e2 } = await supabaseClient.from('instrument_set_template').upsert(rows, { onConflict: 'set_id,model_id' });
      if (e2) throw e2;
    }
    return res.count;
  },
  // One instrument line arriving on its own (qty pieces share the numbers typed).
  // dest = {type:'spare'|'loose'} or {type:'set', setId, reason:'additional'|'replacement', replacesId}
  async receiveInstruments(f, dest, who) {
    const ids = await this._ensureModels([{ name: f.name, code: f.code }], who, f.specialty);
    const bundles = await this._ensureBundles([f], ids, f, who);
    const events = [];
    const rows = this._pieceRows(f, ids[this._modelKey(f.name, f.code)], bundles, {
      source: f.source, source_note: f.source_note || null, received_on: f.received_on || null,
      loose_kind: dest.type === 'spare' ? 'Spare pouched' : (dest.type === 'loose' ? 'Loose' : null),
      created_by: who.name, created_by_id: who.id
    });
    rows.forEach(r => {
      if (dest.type === 'set') {
        events.push({
          instrument_id: r.id, set_id: dest.setId, event_type: 'added_to_set', to_set_id: dest.setId, add_reason: dest.reason,
          replaces_instrument_id: dest.reason === 'replacement' ? dest.replacesId : null,
          actor_id: who.id, actor_name: who.name, note: f.notes || null
        });
      }
    });
    await this._insertChunks('instruments', rows);
    if (events.length) await this._insertChunks('instrument_events', events);
    return { count: rows.length };
  },
  // Many lines at once (the Receive instruments screen): pieces = [{name, code, asset, serial, etched, qty, unread}],
  // dest = {type:'spare'|'loose'}, src = {source, source_note, received_on}.
  async receiveManyInstruments(pieces, dest, src, who) {
    const ids = await this._ensureModels(pieces.map(p => ({ name: p.name, code: p.code })), who, null);
    const bundles = await this._ensureBundles(pieces, ids, src, who);
    const rows = [];
    pieces.forEach(p => {
      rows.push(...this._pieceRows(p, ids[this._modelKey(p.name, p.code)], bundles, {
        source: src.source, source_note: src.source_note || null, received_on: src.received_on || null,
        loose_kind: dest.type === 'spare' ? 'Spare pouched' : 'Loose', created_by: who.name, created_by_id: who.id
      }));
    });
    await this._insertChunks('instruments', rows);
    return { count: rows.length };
  },
  async inventoryEvent(ev, who) {
    const { error } = await supabaseClient.from('instrument_events').insert({ ...ev, actor_id: who.id, actor_name: who.name });
    if (error) throw error;
  },
  // Move existing pieces into a set. A piece that is in another set is taken out first (two history lines, same person):
  // the database refuses to add a piece that is still in a different set.
  async movePiecesToSet(pieces, toSet, who, note, setById) {
    const lab = id => { const s = (setById || {})[id]; return s ? s.set_code : 'another set'; };
    const outs = [], ins = [], n = note ? ' · ' + note : '';
    pieces.forEach(p => {
      if (p.current_set_id === toSet.id) return;
      if (p.current_set_id) outs.push({ instrument_id: p.id, set_id: p.current_set_id, event_type: 'removed_from_set', note: 'moved to ' + toSet.set_code + n, details: { loose_kind: 'Loose', moved_to: toSet.id } });
      ins.push({ instrument_id: p.id, set_id: toSet.id, event_type: 'added_to_set', to_set_id: toSet.id, add_reason: 'additional', note: (p.current_set_id ? 'moved from ' + lab(p.current_set_id) : 'taken from stock') + n });
    });
    const send = async rows => { for (let k = 0; k < rows.length; k += 100) { const { error } = await supabaseClient.from('instrument_events').insert(rows.slice(k, k + 100).map(e => ({ ...e, actor_id: who.id, actor_name: who.name }))); if (error) throw error; } };
    await send(outs); await send(ins);
    return ins.length;
  },
  // Bulk edit: plan = the result of InventoryView._bulkPlan. Same-patch pieces go in one request; every piece still gets its own history line.
  async bulkEditPieces(plan, o, who) {
    const chunks = (arr, n) => { const out = []; for (let k = 0; k < arr.length; k += n) out.push(arr.slice(k, k + n)); return out; };
    const sendEvents = async rows => { for (const c of chunks(rows, 100)) { const { error } = await supabaseClient.from('instrument_events').insert(c.map(e => ({ ...e, actor_id: who.id, actor_name: who.name }))); if (error) throw error; } };
    const bulkNote = n => `bulk edit of ${n} piece${n === 1 ? '' : 's'}`;
    const patches = plan.patches.map(x => ({ inst: x.inst, patch: { ...x.patch } }));
    if (plan.assign) {
      const a = plan.assign, first = a.pieces[0];
      const bid = await this.ensureBundleFor(a.modelId, a.asset, { source: first.source, source_note: first.source_note, received_on: first.received_on }, who);
      const have = ((o.byBundle || {})[bid] || []).length + a.pieces.length, cur = (o.bundleById || {})[bid];
      if (!cur || !cur.pieces_expected || cur.pieces_expected < have) { const { error } = await supabaseClient.from('instrument_bundles').update({ pieces_expected: have }).eq('id', bid); if (error) throw error; }
      a.pieces.forEach(i => { let t = patches.find(x => x.inst.id === i.id); if (!t) { t = { inst: i, patch: {} }; patches.push(t); } t.patch.bundle_id = bid; });
    }
    const groups = {};
    patches.forEach(x => { const k = JSON.stringify(x.patch); (groups[k] = groups[k] || { patch: x.patch, items: [] }).items.push(x.inst); });
    const events = [];
    for (const g of Object.values(groups)) {
      for (const c of chunks(g.items, 100)) {
        const { error } = await supabaseClient.from('instruments').update(g.patch).in('id', c.map(i => i.id));
        if (error) throw error;
      }
      g.items.forEach(i => { const from = {}, to = {}; Object.keys(g.patch).forEach(k => { from[k] = i[k] == null ? null : i[k]; to[k] = g.patch[k]; }); events.push({ instrument_id: i.id, set_id: i.current_set_id || null, event_type: 'edited', note: bulkNote(patches.length), details: { from, to, bulk: true } }); });
    }
    await sendEvents(events);
    if (plan.out.length) await sendEvents(plan.out.map(i => ({ instrument_id: i.id, set_id: i.current_set_id, event_type: 'removed_from_set', note: bulkNote(plan.out.length), details: { loose_kind: o.kind || 'Spare pouched', bulk: true } })));
    if (plan.put.length && o.toSet) await this.movePiecesToSet(plan.put, o.toSet, who, bulkNote(plan.put.length), o.setById);
  },
  async voidPieces(pieces, reason, who) {
    for (let k = 0; k < pieces.length; k += 100) {
      const { error } = await supabaseClient.from('instrument_events').insert(pieces.slice(k, k + 100).map(i => ({ instrument_id: i.id, set_id: i.current_set_id || null, event_type: 'voided', note: reason, actor_id: who.id, actor_name: who.name })));
      if (error) throw error;
    }
  },
  async editInstrument(inst, patch, who) {
    const { error } = await supabaseClient.from('instruments').update(patch).eq('id', inst.id);
    if (error) throw error;
    const from = {}, to = {};
    Object.keys(patch).forEach(k => { from[k] = inst[k] == null ? null : inst[k]; to[k] = patch[k]; });
    await this.inventoryEvent({ instrument_id: inst.id, set_id: inst.current_set_id || null, event_type: 'edited', details: { from, to } }, who);
  },
  async editInventorySet(setRow, patch, who) {
    const { error } = await supabaseClient.from('instrument_sets').update(patch).eq('id', setRow.id);
    if (error) throw error;
    const from = {}, to = {};
    Object.keys(patch).forEach(k => { from[k] = setRow[k] == null ? null : setRow[k]; to[k] = patch[k]; });
    await this.inventoryEvent({ set_id: setRow.id, event_type: 'edited', details: { from, to } }, who);
  },
  async setStandardQty(setId, modelId, qty) {
    if (qty > 0) {
      const { error } = await supabaseClient.from('instrument_set_template').upsert({ set_id: setId, model_id: modelId, qty_expected: qty }, { onConflict: 'set_id,model_id' });
      if (error) throw error;
    } else {
      const { error } = await supabaseClient.from('instrument_set_template').delete().eq('set_id', setId).eq('model_id', modelId);
      if (error) throw error;
    }
  },
  async requestDiscard(inst, reason, who) {
    const { error } = await supabaseClient.from('instrument_discard_requests').insert({
      instrument_id: inst.id, reason, requested_by_id: who.id, requested_by_name: who.name
    });
    if (error) throw error;
  },
  async decideDiscard(req, approve, note, who) {
    const { error } = await supabaseClient.from('instrument_discard_requests').update({
      status: approve ? 'Approved' : 'Rejected', decided_by_id: who.id, decided_by_name: who.name, decision_note: note || null
    }).eq('id', req.id).eq('status', 'Pending');
    if (error) throw error;
  },
  // Ultrasonic loads go through the offline queue like the other logbooks; items
  // reference the load by a client-made id so they can queue behind it in order.
  async addUltrasonicLoad(load, items) {
    const serial_number = await this.generateSerialNumber('ultrasonic_loads', 'serial_number', 'UC');
    const id = generateUUID();
    const r1 = await OfflineQueue.submit('insert', 'ultrasonic_loads', { ...load, id, serial_number });
    const rows = items.map(it => ({ id: generateUUID(), load_id: id, set_id: it.set_id || null, instrument_id: it.instrument_id || null }));
    const r2 = await OfflineQueue.submit('insert', 'ultrasonic_load_items', rows);
    return { queued: !!(r1.queued || r2.queued), serial_number };
  },
  async listUltrasonicLoads(limit = 30) {
    const { data, error } = await supabaseClient.from('ultrasonic_loads')
      .select('*, ultrasonic_load_items(set_id, instrument_id)').order('created_at', { ascending: false }).limit(limit);
    if (error) throw error;
    return data;
  },

  // ---------- AUDIT LOG (append-only — see js/audit-log.js) ----------
  // Direct insert, deliberately NOT through OfflineQueue: the whole point
  // is that the admin action must not proceed unless its record landed.
  async addAuditLog(entry) {
    const { error } = await supabaseClient.from('audit_log').insert(entry);
    if (error) throw error;
  },
  async listAuditLog(limit = 100) {
    const { data, error } = await supabaseClient.from('audit_log').select('*').order('created_at', { ascending: false }).limit(limit);
    if (error) throw error;
    return data;
  },

  // ---------- STAFF ----------
  // Never select('*') from staff: after the security lockdown (see
  // sql/migration_security_1b_lockdown.sql) the public key may not read the
  // PIN / recovery-answer columns, and a '*' would be refused outright.
  STAFF_COLS: 'id,name,job_title,role,active,department,department_other,shift_start,shift_end,pin_changed,security_question_1,security_question_2,created_at',

  // Staff who work the logbooks. Inventory encoders (data entry for the Instrument Inventory only) are
  // left out on purpose, so they never show up in a logbook's name picker, assignments, reports or alarms.
  async listActiveStaff() {
    return cacheReadThrough('cssd_cache_active_staff', async () => {
      const { data, error } = await supabaseClient.from('staff').select(this.STAFF_COLS).eq('active', true).neq('role', 'department').neq('role', 'inventory_encoder').order('name');
      if (error) throw error;
      return data;
    });
  },
  // Everyone who can log in to the CSSD app, inventory encoders included (login screen, admin, inventory PIN prompts).
  async listActiveStaffAll() {
    return cacheReadThrough('cssd_cache_active_staff_all', async () => {
      const { data, error } = await supabaseClient.from('staff').select(this.STAFF_COLS).eq('active', true).neq('role', 'department').order('name');
      if (error) throw error;
      return data;
    });
  },
  // ---------- DEPARTMENT ACCOUNTS (external ER/OPD/OR/Ward staff) ----------
  async listDepartmentAccounts(department) {
    let q = supabaseClient.from('staff').select(this.STAFF_COLS).eq('role', 'department').eq('active', true).order('name');
    if (department) q = q.eq('department', department);
    const { data, error } = await q;
    if (error) throw error;
    return data;
  },
  // PINs are stored as salted hashes and cannot be compared across people, so
  // "is this PIN already used by someone else" can no longer be asked (and
  // asking it would let anyone probe other people's PINs). Kept so callers
  // need no change; the PIN is always tied to a name, so duplicates are harmless.
  async isPinTaken(pin, excludeStaffId) {
    if (this._secureMode === true) return false;
    let q = supabaseClient.from('staff').select('id').eq('pin', pin).eq('active', true);
    if (excludeStaffId) q = q.neq('id', excludeStaffId);
    const { data, error } = await q;
    if (error) {
      if (error.code === '42501') return false;   // not readable any more (lockdown applied)
      throw error;
    }
    return (data || []).length > 0;
  },
  async listAllStaff() {
    const { data, error } = await supabaseClient.from('staff').select(this.STAFF_COLS).neq('role', 'department').order('active', { ascending: false }).order('name');
    if (error) throw error;
    return data;
  },
  async listSuperusers() {
    const { data, error } = await supabaseClient.from('staff').select(this.STAFF_COLS).eq('role', 'superuser').eq('active', true).order('name');
    if (error) throw error;
    return data;
  },

  // ---------- CREDENTIALS ----------
  // PIN checks run on the server (functions from sql/migration_security_1a).
  // If those functions are not installed yet, everything falls back to the
  // original behaviour so the app keeps working during the rollout.
  _secureMode: null,     // null = not known yet, true = server functions present, false = original mode
  _isMissingFn(err) {
    return !!err && (err.code === 'PGRST202' || err.code === '42883' || /could not find the function|function .* does not exist/i.test(err.message || ''));
  },
  async _rpc(name, args) {
    const { data, error } = await supabaseClient.rpc(name, args);
    if (error) {
      if (this._isMissingFn(error)) { this._secureMode = false; return { missing: true }; }
      throw error;
    }
    this._secureMode = true;
    return { data };
  },

  // Remembers, on THIS device only, that this person proved their PIN online,
  // so they can still sign in when the connection is down. Only a salted
  // SHA-256 is kept, never the PIN itself.
  async _pinFingerprint(staffId, pin, salt) {
    const bytes = new TextEncoder().encode(salt + ':' + staffId + ':' + pin);
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('');
  },
  async _rememberPin(staffId, pin) {
    try {
      if (!(window.crypto && crypto.subtle)) return;
      const salt = generateUUID();
      localStorage.setItem('cssd_pinv_' + staffId, salt + '|' + await this._pinFingerprint(staffId, pin, salt));
    } catch (e) { /* storage blocked: offline sign-in just won't be available */ }
  },
  async _localPinCheck(staffId, pin) {     // true / false, or null if this device has never verified them
    try {
      const v = localStorage.getItem('cssd_pinv_' + staffId);
      if (!v || !(window.crypto && crypto.subtle)) return null;
      const [salt, fp] = v.split('|');
      return (await this._pinFingerprint(staffId, pin, salt)) === fp;
    } catch (e) { return null; }
  },

  // Resolves 'ok' | 'bad' | 'locked' | 'nodevice' (offline, and this device has
  // never seen them sign in). Throws only for real server errors.
  async verifyPin(staffId, pin) {
    let status;
    try {
      const r = await this._rpc('verify_staff_pin', { p_staff_id: staffId, p_pin: pin });
      if (!r.missing) status = r.data;
      else {
        const { data, error } = await supabaseClient.from('staff').select('pin').eq('id', staffId).single();
        if (error) throw error;
        status = data && data.pin === pin ? 'ok' : 'bad';
      }
    } catch (e) {
      if (!OfflineQueue.isLikelyNetworkError(e)) throw e;
      const local = await this._localPinCheck(staffId, pin);
      return local === null ? 'nodevice' : (local ? 'ok' : 'bad');
    }
    if (status === 'ok') await this._rememberPin(staffId, pin);
    else if (status === 'bad' && (await this._localPinCheck(staffId, pin)) === true) { try { localStorage.removeItem('cssd_pinv_' + staffId); } catch (e) {} }
    return status;
  },
  // Plain-English text for a non-ok result.
  pinProblemText(status) {
    if (status === 'locked') return 'Too many wrong tries — this account is locked for a few minutes.';
    if (status === 'nodevice') return 'No connection. You can only sign in offline on a device where you have already signed in.';
    return 'Incorrect PIN. Try again.';
  },

  // A person sets their own new PIN, proving the current one (and optionally
  // saving their two recovery questions at the same time).
  async changeOwnPin(staffId, currentPin, newPin, qa) {
    const r = await this._rpc('set_pin_with_pin', {
      p_staff_id: staffId, p_current_pin: currentPin, p_new_pin: newPin,
      p_q1: qa ? qa.q1 : null, p_a1: qa ? qa.a1 : null, p_q2: qa ? qa.q2 : null, p_a2: qa ? qa.a2 : null
    });
    let status;
    if (r.missing) {
      const fields = { pin: newPin, pin_changed: true };
      if (qa) Object.assign(fields, {
        security_question_1: qa.q1, security_answer_1: qa.a1.trim().toLowerCase(),
        security_question_2: qa.q2, security_answer_2: qa.a2.trim().toLowerCase()
      });
      await this.updateStaff(staffId, fields);
      status = 'ok';
    } else status = r.data;
    if (status === 'ok') await this._rememberPin(staffId, newPin);
    return status;
  },
  // Forgot-PIN, step 1: are the two answers right? 'ok' | 'bad' | 'locked'
  async verifyAnswers(staffId, a1, a2) {
    const r = await this._rpc('verify_security_answers', { p_staff_id: staffId, p_a1: a1, p_a2: a2 });
    if (!r.missing) return r.data;
    const { data, error } = await supabaseClient.from('staff').select('security_answer_1,security_answer_2').eq('id', staffId).single();
    if (error) throw error;
    return (a1.trim().toLowerCase() === (data.security_answer_1 || '').toLowerCase() && a2.trim().toLowerCase() === (data.security_answer_2 || '').toLowerCase()
      && data.security_answer_1 && data.security_answer_2) ? 'ok' : 'bad';
  },
  // Forgot-PIN, step 2: set the new PIN (answers are checked again on the server).
  async resetPinWithAnswers(staffId, a1, a2, newPin) {
    const r = await this._rpc('set_pin_with_answers', { p_staff_id: staffId, p_a1: a1, p_a2: a2, p_new_pin: newPin });
    let status;
    if (r.missing) { await this.updateStaff(staffId, { pin: newPin, pin_changed: true }); status = 'ok'; }
    else status = r.data;
    if (status === 'ok') await this._rememberPin(staffId, newPin);
    return status;
  },
  // A superuser (who just confirmed with IdentityConfirm) resets someone to the
  // default PIN. `actor` is the object IdentityConfirm returned.
  async adminResetPin(actor, targetId) {
    const r = await this._rpc('admin_reset_pin', { p_actor_id: actor.id, p_actor_pin: actor._pin, p_target_id: targetId });
    if (r.missing) { await this.resetStaffPin(targetId); return; }
    if (r.data !== 'ok') throw new Error(r.data === 'locked' ? 'That superuser account is locked for a few minutes' : 'The superuser PIN was not accepted');
    try { localStorage.removeItem('cssd_pinv_' + targetId); } catch (e) {}
  },
  // Creates an account on the default PIN. Department accounts register
  // themselves (no actor); every other role needs `actor` = a superuser who
  // just confirmed.
  async createAccount(fields, actor) {
    const r = await this._rpc('create_staff_account', {
      p_name: fields.name, p_job_title: fields.job_title || null, p_role: fields.role,
      p_shift_start: fields.shift_start || null, p_shift_end: fields.shift_end || null,
      p_department: fields.department || null, p_department_other: fields.department_other || null,
      p_actor_id: actor ? actor.id : null, p_actor_pin: actor ? actor._pin : null
    });
    if (r.missing) {
      return this.addStaff({ ...fields, pin: '0000', pin_changed: false, active: true });
    }
    const res = r.data || {};
    if (res.result === 'name_taken') throw new Error('Someone with that name already exists');
    if (res.result === 'locked') throw new Error('That superuser account is locked for a few minutes');
    if (res.result !== 'ok') throw new Error(res.result === 'forbidden' ? 'Only a superuser can create this kind of account' : 'The account could not be created (' + res.result + ')');
    const { data, error } = await supabaseClient.from('staff').select(this.STAFF_COLS).eq('id', res.id).single();
    if (error) throw error;
    return data;
  },

  async addStaff(fields) {
    const { data, error } = await supabaseClient.from('staff').insert(fields).select(this.STAFF_COLS).single();
    if (error) throw error;
    return data;
  },
  async updateStaff(id, fields) {
    const { error } = await supabaseClient.from('staff').update(fields).eq('id', id);
    if (error) throw error;
  },
  async deactivateStaff(id) {
    const { error } = await supabaseClient.from('staff').update({ active: false }).eq('id', id);
    if (error) throw error;
  },
  async activateStaff(id) {
    const { error } = await supabaseClient.from('staff').update({ active: true }).eq('id', id);
    if (error) throw error;
  },
  // Total entries this person has ever logged, across all six logbooks —
  // shown on the Archived Staff tab so a person's history stays visible
  // after archiving (backlog item #8).
  async countStaffLogs(staffId) {
    const tables = ['ro_water_quality', 'equipment_downtime', 'sterilization_cycles', 'sterilizer_qa_tests', 'brush_logs', 'instrument_maintenance'];
    const counts = await Promise.all(tables.map(t =>
      supabaseClient.from(t).select('id', { count: 'exact', head: true }).eq('staff_id', staffId)
    ));
    return counts.reduce((sum, r) => sum + (r.count || 0), 0);
  },
  async resetStaffPin(id) {
    const { error } = await supabaseClient.from('staff').update({
      pin: '0000', pin_changed: false,
      security_question_1: null, security_answer_1: null,
      security_question_2: null, security_answer_2: null
    }).eq('id', id);
    if (error) throw error;
  },

  // ---------- APP META ----------
  async getAppMeta() {
    const { data, error } = await supabaseClient.from('app_meta').select('*').eq('id', 1).single();
    if (error) throw error;
    return data;
  },
  async updateAppMeta(fields) {
    const { error } = await supabaseClient.from('app_meta').update(fields).eq('id', 1);
    if (error) throw error;
  },

  // ---------- LOGBOOK ASSIGNMENTS ----------
  async listAssignments() {
    const { data, error } = await supabaseClient.from('logbook_assignments').select('*, staff:staff_id(name)').order('logbook').order('priority_rank');
    if (error) throw error;
    return data;
  },
  async setAssignment(logbook, priorityRank, staff_id) {
    const { error } = await supabaseClient.from('logbook_assignments').upsert(
      { logbook, priority_rank: priorityRank, staff_id },
      { onConflict: 'logbook,priority_rank' }
    );
    if (error) throw error;
  },

  // ---------- RO PARAMETERS (admin-configurable catalog) ----------
  async listRoParameters(activeOnly) {
    return cacheReadThrough('cssd_cache_ro_params' + (activeOnly ? '_active' : ''), async () => {
      let q = supabaseClient.from('ro_parameters').select('*').order('sort_order');
      if (activeOnly) q = q.eq('active', true);
      const { data, error } = await q;
      if (error) throw error;
      return data;
    });
  },
  async addRoParameter(fields) {
    const { error } = await supabaseClient.from('ro_parameters').insert(fields);
    if (error) throw error;
  },
  async updateRoParameter(id, fields) {
    const { error } = await supabaseClient.from('ro_parameters').update(fields).eq('id', id);
    if (error) throw error;
  },

  // ---------- RO TESTERS (testing device/kit catalog) ----------
  async listRoTesters(activeOnly) {
    return cacheReadThrough('cssd_cache_ro_testers' + (activeOnly ? '_active' : ''), async () => {
      let q = supabaseClient.from('ro_testers').select('*').order('name');
      if (activeOnly) q = q.eq('active', true);
      const { data, error } = await q;
      if (error) throw error;
      return data;
    });
  },
  async addRoTester(fields) {
    const { error } = await supabaseClient.from('ro_testers').insert(fields);
    if (error) throw error;
  },
  async updateRoTester(id, fields) {
    const { error } = await supabaseClient.from('ro_testers').update(fields).eq('id', id);
    if (error) throw error;
  },

  // ---------- RO WATER QUALITY ----------
  async addRoLog(entry) {
    const serial_number = await this.generateSerialNumber('ro_water_quality', 'serial_number', 'RO');
    return OfflineQueue.submit('insert', 'ro_water_quality', { ...entry, serial_number });
  },
  async listRoLogs({ from, to, limit } = {}) {
    let q = supabaseClient.from('ro_water_quality').select('*').order('log_date', { ascending: false }).order('log_time', { ascending: false });
    if (from) q = q.gte('log_date', from);
    if (to) q = q.lte('log_date', to);
    if (limit) q = q.limit(limit);
    const { data, error } = await q;
    if (error) throw error;
    return data;
  },

  // ---------- MACHINES (autoclave + RO) ----------
  async listMachines(type) {
    return cacheReadThrough('cssd_cache_machines' + (type ? '_' + type : ''), async () => {
      let q = supabaseClient.from('machines').select('*').eq('active', true).order('machine_id');
      if (type) q = q.eq('machine_type', type);
      const { data, error } = await q;
      if (error) throw error;
      return data;
    });
  },
  async listAllMachines() {
    return cacheReadThrough('cssd_cache_all_machines', async () => {
      const { data, error } = await supabaseClient.from('machines').select('*').order('machine_type').order('machine_id');
      if (error) throw error;
      return data;
    });
  },
  async addMachine(fields) {
    const { error } = await supabaseClient.from('machines').insert(fields);
    if (error) throw error;
  },
  async updateMachine(id, fields) {
    const { error } = await supabaseClient.from('machines').update(fields).eq('id', id);
    if (error) throw error;
  },
  async setMachineActive(id, active) {
    const { error } = await supabaseClient.from('machines').update({ active }).eq('id', id);
    if (error) throw error;
  },

  // ---------- EQUIPMENT DOWNTIME ----------
  async addDowntimeLog(entry) {
    const serial_number = await this.generateSerialNumber('equipment_downtime', 'serial_number', 'EQ');
    return OfflineQueue.submit('insert', 'equipment_downtime', { ...entry, serial_number });
  },
  async updateDowntimeLog(id, fields) {
    return OfflineQueue.submit('update', 'equipment_downtime', fields, id);
  },
  async listDowntimeLogs({ from, to, limit } = {}) {
    let q = supabaseClient.from('equipment_downtime').select('*').order('time_broken', { ascending: false });
    if (from) q = q.gte('time_broken', from);
    if (to) q = q.lte('time_broken', to + 'T23:59:59');
    if (limit) q = q.limit(limit);
    const { data, error } = await q;
    if (error) throw error;
    return data;
  },
  async listOpenDowntimeLogs() {
    const { data, error } = await supabaseClient.from('equipment_downtime').select('*').eq('status', 'Open').order('time_broken', { ascending: false });
    if (error) throw error;
    return data;
  },

  // ---------- BRUSHES (master list) ----------
  async listActiveBrushes() {
    const { data, error } = await supabaseClient.from('brushes').select('*').eq('active', true).order('brush_id');
    if (error) throw error;
    return data;
  },
  async listAllBrushes() {
    const { data, error } = await supabaseClient.from('brushes').select('*').order('brush_id');
    if (error) throw error;
    return data;
  },
  async nextBrushId() {
    const { data, error } = await supabaseClient.from('brushes').select('brush_id').order('brush_id', { ascending: false }).limit(1);
    if (error) throw error;
    if (!data || data.length === 0) return 'BR-001';
    const lastNum = parseInt((data[0].brush_id.match(/\d+/) || ['0'])[0], 10);
    return 'BR-' + String(lastNum + 1).padStart(3, '0');
  },
  async registerBrush(fields) {
    const { error } = await supabaseClient.from('brushes').insert(fields);
    if (error) throw error;
  },
  async setBrushActive(id, active) {
    const { error } = await supabaseClient.from('brushes').update({ active }).eq('id', id);
    if (error) throw error;
  },
  // Part of the same "log a replacement" flow as addBrushLog below — routed
  // through the offline queue too so both halves behave consistently when
  // there's no connection (backlog item #11).
  async markBrushReplaced(brushId, dateFirstUsed) {
    return OfflineQueue.submit('update', 'brushes', { date_first_used: dateFirstUsed }, brushId, 'brush_id');
  },

  // ---------- BRUSH LOGS ----------
  async addBrushLog(entry) {
    return OfflineQueue.submit('insert', 'brush_logs', entry);
  },
  async listBrushLogs({ from, to, limit, brush_id } = {}) {
    let q = supabaseClient.from('brush_logs').select('*').order('log_date', { ascending: false });
    if (from) q = q.gte('log_date', from);
    if (to) q = q.lte('log_date', to);
    if (brush_id) q = q.eq('brush_id', brush_id);
    if (limit) q = q.limit(limit);
    const { data, error } = await q;
    if (error) throw error;
    return data;
  },

  // ---------- STERILIZATION CYCLES ----------
  async addCycle(entry) {
    const cycle_number = await this.generateSerialNumber('sterilization_cycles', 'cycle_number', 'CYC');
    // Generate the id client-side rather than relying on the DB to hand
    // one back — OfflineQueue.submit() never returns inserted row data
    // (and can't, when queued offline there's no server round-trip yet),
    // so this is the only reliable way the caller gets an id immediately.
    const id = generateUUID();
    const result = await OfflineQueue.submit('insert', 'sterilization_cycles', { ...entry, id, cycle_number });
    return { ...result, id, cycle_number };
  },
  async updateCycle(id, fields) {
    return OfflineQueue.submit('update', 'sterilization_cycles', fields, id);
  },
  async deleteCycleDraft(id) {
    return OfflineQueue.submit('delete', 'sterilization_cycles', null, id);
  },
  // Runs opportunistically whenever someone visits Cycle Log — finds
  // any reservation that was never actually committed (machine_id
  // still null) and is older than 24h, and deletes it so the cycle
  // number frees up. A direct call rather than going through the
  // offline queue, since this inherently needs connectivity just to
  // know what's orphaned in the first place — if offline, it simply
  // gets another chance the next time someone with a connection opens
  // this page. Failing silently is correct here, not a bug to surface.
  async cleanupOrphanedCycleDrafts(excludeId) {
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    try {
      let q = supabaseClient.from('sterilization_cycles').delete()
        .eq('status', 'Draft').is('machine_id', null).lt('created_at', cutoff);
      if (excludeId) q = q.neq('id', excludeId);
      const { error } = await q;
      if (error) throw error;
    } catch (e) { /* best-effort — next visitor with connectivity gets another chance */ }
  },
  async listOpenCycles() {
    const { data, error } = await supabaseClient.from('sterilization_cycles').select('*').eq('status', 'In Progress').order('time_start', { ascending: false });
    if (error) throw error;
    return data;
  },
  async listDraftCycles() {
    const { data, error } = await supabaseClient.from('sterilization_cycles').select('*').eq('status', 'Draft').order('created_at', { ascending: false });
    if (error) throw error;
    return data;
  },
  async listCycles({ from, to, machine_id, limit } = {}) {
    let q = supabaseClient.from('sterilization_cycles').select('*').order('time_start', { ascending: false });
    if (from) q = q.gte('time_start', from);
    if (to) q = q.lte('time_start', to + 'T23:59:59');
    if (machine_id) q = q.eq('machine_id', machine_id);
    if (limit) q = q.limit(limit);
    const { data, error } = await q;
    if (error) throw error;
    return data;
  },

  // Aborted cycles never started, so they have no time_start and the
  // normal listCycles() date filter can't see them — they are found by
  // aborted_at instead. Two simple queries merged client-side (no joins).
  async listAbortedCycles({ from, to, limit } = {}) {
    let q = supabaseClient.from('sterilization_cycles').select('*').eq('status', 'Aborted').order('aborted_at', { ascending: false });
    if (from) q = q.gte('aborted_at', from);
    if (to) q = q.lte('aborted_at', to + 'T23:59:59');
    if (limit) q = q.limit(limit);
    const { data, error } = await q;
    if (error) throw error;
    return data;
  },
  // History = normal cycles + aborted ones, newest first. Each row gets
  // sort_at (time_start, or aborted_at for an aborted one) for sorting and
  // date filtering. If the aborted lookup fails (e.g. the P1 migration has
  // not been run yet) history still loads without them.
  async listCyclesWithAborted(opts = {}) {
    const normal = await this.listCycles(opts);
    let aborted = [];
    try { aborted = await this.listAbortedCycles(opts); } catch (e) { /* degrade gracefully */ }
    return [...normal, ...aborted]
      .map(r => ({ ...r, sort_at: r.time_start || r.aborted_at }))
      .sort((a, b) => (b.sort_at || '').localeCompare(a.sort_at || ''))
      .slice(0, opts.limit || 100000);
  },

  // ---------- STERILIZER QA TESTS ----------
  // test_type is one of 'Bowie-Dick' | 'BI' | 'Dummy' (matches machines.applicable_tests
  // naming). Bowie-Dick and Dummy are single-entry; BI is a two-stage lifecycle
  // (status 'Incubating' -> 'Completed') tracked on one row.
  async addQaTest(entry) {
    const serial_number = await this.generateSerialNumber('sterilizer_qa_tests', 'serial_number', 'QA');
    return OfflineQueue.submit('insert', 'sterilizer_qa_tests', { ...entry, serial_number });
  },
  async updateQaTest(id, fields) {
    return OfflineQueue.submit('update', 'sterilizer_qa_tests', fields, id);
  },
  async getQaTestByCycle(cycleId) {
    const { data, error } = await supabaseClient.from('sterilizer_qa_tests').select('*').eq('cycle_id', cycleId).maybeSingle();
    if (error) throw error;
    return data;
  },
  async listQaTestsByCycleIds(cycleIds) {
    if (!cycleIds || cycleIds.length === 0) return [];
    const { data, error } = await supabaseClient.from('sterilizer_qa_tests').select('*').in('cycle_id', cycleIds);
    if (error) throw error;
    return data;
  },
  async listIncubatingBiTests() {
    const { data, error } = await supabaseClient.from('sterilizer_qa_tests').select('*').eq('test_type', 'BI').eq('status', 'Incubating').order('bi_incubation_date', { ascending: true });
    if (error) throw error;
    return data;
  },
  async listQaTests({ from, to, machine_id, test_type, limit } = {}) {
    let q = supabaseClient.from('sterilizer_qa_tests').select('*').order('date_of_test', { ascending: false }).order('time_of_test', { ascending: false });
    if (from) q = q.gte('date_of_test', from);
    if (to) q = q.lte('date_of_test', to);
    if (machine_id) q = q.eq('machine_id', machine_id);
    if (test_type) q = q.eq('test_type', test_type);
    if (limit) q = q.limit(limit);
    const { data, error } = await q;
    if (error) throw error;
    return data;
  },

  // ---------- INSTRUMENT MAINTENANCE ----------
  async addInstrumentMaintenance(entry) {
    const serial_number = await this.generateSerialNumber('instrument_maintenance', 'serial_number', 'IM');
    return OfflineQueue.submit('insert', 'instrument_maintenance', { ...entry, serial_number });
  },
  async updateInstrumentMaintenance(id, fields) {
    return OfflineQueue.submit('update', 'instrument_maintenance', fields, id);
  },
  async listInstrumentMaintenance({ from, to, limit } = {}) {
    let q = supabaseClient.from('instrument_maintenance').select('*').order('created_at', { ascending: false });
    if (from) q = q.gte('created_at', from);
    if (to) q = q.lte('created_at', to + 'T23:59:59');
    if (limit) q = q.limit(limit);
    const { data, error } = await q;
    if (error) throw error;
    return data;
  },
  async listOpenInstrumentMaintenance() {
    const { data, error } = await supabaseClient.from('instrument_maintenance').select('*').eq('status', 'Out').order('created_at', { ascending: false });
    if (error) throw error;
    return data;
  },

  // ---------- INSTRUMENT HANDOVER (7th logbook) ----------
  // Two-stage, same pattern as Equipment Downtime: Intake creates the row
  // ('Processing'), Release flips it ('Released'). No blocking-while-open —
  // a department can legitimately send several batches in one day.
  async addHandoverIntake(entry) {
    const serial_number = await this.generateSerialNumber('instrument_handovers', 'serial_number', 'HO');
    return OfflineQueue.submit('insert', 'instrument_handovers', { ...entry, serial_number });
  },
  async releaseHandover(id, fields) {
    return OfflineQueue.submit('update', 'instrument_handovers', fields, id);
  },
  // Per-item tracking (handover_items) — only ever called once BOTH
  // the department and CSSD PIN confirmations are met for that item;
  // there is no earlier, partial insert. Also keeps the batch
  // record's own load_contents JSONB in sync (read-modify-write,
  // since OfflineQueue.submit overwrites fields rather than appending)
  // so the existing wide-dashboard/status-badge/intake-verification
  // code — all built around load_contents — keeps working unchanged.
  async addHandoverItem(handoverId, item) {
    return OfflineQueue.submit('insert', 'handover_items', { ...item, handover_id: handoverId });
  },
  async appendHandoverLoadContentsItem(handoverId, item) {
    const { data, error } = await supabaseClient.from('instrument_handovers').select('load_contents').eq('id', handoverId).single();
    if (error) throw error;
    const items = data.load_contents || [];
    items.push({ id: generateUUID(), name: item.item_name, qty: item.qty });
    return OfflineQueue.submit('update', 'instrument_handovers', { load_contents: items }, handoverId);
  },
  // Release pathway — fully submitted items (both Submission PINs
  // already met) not yet marked ready by CSSD.
  // Distinguishes a batch created via the new per-item flow (has rows
  // here) from a genuinely old-style batch (never will) — the old
  // batch-level dashboard uses this to exclude new-style batches from
  // sections gated on intake_verified_at, a field the new flow never
  // sets, since those batches' real progress lives in handover_items
  // instead and would otherwise look permanently stuck.
  async listHandoverIdsWithItems() {
    const { data, error } = await supabaseClient.from('handover_items').select('handover_id');
    if (error) throw error;
    return new Set(data.map(r => r.handover_id));
  },
  async listHandoverItemsAwaitingReady() {
    const { data, error } = await supabaseClient.from('handover_items').select('*')
      .not('cssd_submit_confirmed_at', 'is', null).is('ready_for_release_at', null).order('created_at', { ascending: true });
    if (error) throw error;
    return data.filter(it => !it.closed_out_at);   // filtered here, not in the query, so it works before the close-out migration is run
  },
  // Broader than the above — every item still "in progress" at CSSD
  // regardless of whether it's been marked ready yet, for the
  // per-item turnaround alarm (which needs to track from submission
  // all the way to full release, not just up to the ready-marking
  // step).
  async listHandoverItemsInProgress() {
    const { data, error } = await supabaseClient.from('handover_items').select('*')
      .not('cssd_submit_confirmed_at', 'is', null).is('cssd_release_confirmed_at', null).order('created_at', { ascending: true });
    if (error) throw error;
    return data.filter(it => !it.closed_out_at);
  },
  // Superuser close-out (see sql/migration_handover_item_closeout.sql). Online only,
  // on purpose: it must not sit in an offline queue where nobody sees it fail.
  async closeOutHandoverItems(itemIds, reason, who) {
    const { data, error } = await supabaseClient.from('handover_items').update({
      closed_out_at: TrueTime.nowISO(), closed_out_by_id: who.id, closed_out_by_name: who.name, closed_out_reason: reason
    }).in('id', itemIds).is('cssd_release_confirmed_at', null).select('id');
    if (error) throw error;
    return data.length;
  },
  // What a master "verify all" would touch right now (superuser clean-up in Admin).
  async listOpenHandoverWork() {
    const [batches, released] = await Promise.all([
      this.listProcessingHandovers(),
      supabaseClient.from('instrument_handovers').select('*').eq('status', 'Released').then(r => { if (r.error) throw r.error; return r.data; })
    ]);
    const perItem = batches.filter(b => b._items && b._items.length);
    const items = [];
    perItem.forEach(b => b._items.forEach(it => { if (!it.cssd_release_confirmed_at && !it.closed_out_at) items.push({ ...it, _batch: b }); }));
    return {
      items,                                                   // open per-item lines
      oldProcessing: batches.filter(b => !(b._items && b._items.length)),   // old-style, still "Processing"
      oldReleased: released                                    // old-style, released and waiting for the department's Verify Received
    };
  },
  // Master clean-up. Never invents a release time: per-item lines are CLOSED OUT, and old-style
  // batches are marked Received with a remark saying a superuser verified them in bulk.
  async bulkVerifyHandovers(work, reason, who) {
    const now = TrueTime.nowISO();
    let itemCount = 0;
    if (work.items.length) itemCount = await this.closeOutHandoverItems(work.items.map(i => i.id), reason, who);
    const oldIds = work.oldProcessing.concat(work.oldReleased).map(b => b.id);
    if (oldIds.length) {
      const remark = `Verified in bulk by superuser ${who.name} on ${now.slice(0, 10)}: ${reason}`;
      const { error } = await supabaseClient.from('instrument_handovers').update({
        status: 'Received', received_verified_by_id: who.id, received_verified_by_name: who.name,
        received_verified_at: now, receipt_remarks: remark
      }).in('id', oldIds);
      if (error) throw error;
    }
    return { items: itemCount, batches: oldIds.length };
  },
  async markHandoverItemReady(itemId, fields) {
    return OfflineQueue.submit('update', 'handover_items', fields, itemId);
  },
  // Items CSSD has marked ready, scoped to one department — release
  // confirmation still pending on one or both sides. Two simple
  // queries (get this department's batch ids, then items belonging to
  // them) rather than a cross-table filter, since that join syntax
  // isn't otherwise proven to work anywhere in this codebase and this
  // app has no way to test it before it's actually deployed live.
  async listHandoverItemsReadyForRelease(department) {
    const { data: batches, error: batchErr } = await supabaseClient.from('instrument_handovers').select('id').eq('department', department);
    if (batchErr) throw batchErr;
    const batchIds = batches.map(b => b.id);
    if (batchIds.length === 0) return [];
    const { data, error } = await supabaseClient.from('handover_items').select('*')
      .not('ready_for_release_at', 'is', null).is('cssd_release_confirmed_at', null)
      .in('handover_id', batchIds).order('ready_for_release_at', { ascending: true });
    if (error) throw error;
    return data.filter(it => !it.closed_out_at);
  },
  async confirmHandoverItemRelease(itemId, fields) {
    return OfflineQueue.submit('update', 'handover_items', fields, itemId);
  },
  // Items fully released (both Release PINs confirmed) for one
  // department — nothing previously surfaced this after the fact,
  // an item just left the "ready for release" list with no further
  // visibility. Same two-query pattern as listHandoverItemsReadyForRelease
  // above, for the same reason — no proven cross-table join precedent
  // in this codebase.
  async listRecentlyReleasedItemsForDepartment(department, limit = 30) {
    const { data: batches, error: batchErr } = await supabaseClient.from('instrument_handovers').select('id').eq('department', department);
    if (batchErr) throw batchErr;
    const batchIds = batches.map(b => b.id);
    if (batchIds.length === 0) return [];
    const { data, error } = await supabaseClient.from('handover_items').select('*')
      .not('cssd_release_confirmed_at', 'is', null)
      .in('handover_id', batchIds).order('cssd_release_confirmed_at', { ascending: false }).limit(limit);
    if (error) throw error;
    return data;
  },
  // CSSD-side equivalent of the above — no department scope, since
  // CSSD staff serve every department, not just one. Still needs a
  // second query for each item's batch (department, serial_number),
  // since handover_items itself doesn't store department directly —
  // same two-query approach as everywhere else this same need has
  // come up, since there's still no proven cross-table join
  // precedent in this codebase.
  async listRecentlyReleasedItems(limit = 30) {
    const { data: items, error } = await supabaseClient.from('handover_items').select('*')
      .not('cssd_release_confirmed_at', 'is', null).order('cssd_release_confirmed_at', { ascending: false }).limit(limit);
    if (error) throw error;
    if (items.length === 0) return [];
    const batchIds = [...new Set(items.map(it => it.handover_id))];
    const { data: batches, error: batchErr } = await supabaseClient.from('instrument_handovers').select('id, department, department_other, serial_number').in('id', batchIds);
    if (batchErr) throw batchErr;
    const batchById = new Map(batches.map(b => [b.id, b]));
    return items.map(it => ({ ...it, _batch: batchById.get(it.handover_id) || null }));
  },
  // A batch made by the per-item flow keeps status 'Processing' for its whole
  // life (nothing ever flips it), so on its own the batch row cannot say whether
  // its work is finished. This attaches `_items` (a few columns per item line)
  // to every batch that has item rows, so the screens can tell "all items
  // released" from "still open". Old-style batches get no `_items`. If the items
  // cannot be read the rows come back unchanged, so a list never fails over it.
  async _attachItemSummary(rows) {
    if (!rows || !rows.length) return rows;
    try {
      const ids = rows.map(r => r.id);
      let items;
      if (ids.length <= 50) {
        const { data, error } = await supabaseClient.from('handover_items').select('*').in('handover_id', ids);
        if (error) throw error;
        items = data;
      } else {
        items = await this._fetchAll(() => supabaseClient.from('handover_items').select('*').order('created_at', { ascending: true }));
      }
      const by = new Map();
      items.forEach(it => { if (!by.has(it.handover_id)) by.set(it.handover_id, []); by.get(it.handover_id).push(it); });
      rows.forEach(r => { if (by.has(r.id)) r._items = by.get(r.id); });
    } catch (e) { /* leave rows as they are */ }
    return rows;
  },
  async listProcessingHandovers() {
    const { data, error } = await supabaseClient.from('instrument_handovers').select('*').eq('status', 'Processing').order('received_at', { ascending: true });
    if (error) throw error;
    return this._attachItemSummary(data);
  },
  async listReleasedForDepartment(department) {
    const { data, error } = await supabaseClient.from('instrument_handovers').select('*').eq('status', 'Released').eq('department', department).order('released_at', { ascending: true });
    if (error) throw error;
    return data;
  },
  async listProcessingForDepartment(department) {
    const { data, error } = await supabaseClient.from('instrument_handovers').select('*').eq('status', 'Processing').eq('department', department).order('received_at', { ascending: true });
    if (error) throw error;
    return this._attachItemSummary(data);
  },
  async listIntakeDiscrepanciesForDepartment(department) {
    const { data, error } = await supabaseClient.from('instrument_handovers').select('*').eq('department', department).eq('has_intake_discrepancy', true).not('intake_discrepancy_notified_at', 'is', null).order('intake_discrepancy_notified_at', { ascending: false });
    if (error) throw error;
    return data;
  },
  async listPendingBalanceForDepartment(department) {
    const { data, error } = await supabaseClient.from('instrument_handovers').select('*').eq('has_pending_balance', true).eq('department', department).order('received_verified_at', { ascending: true });
    if (error) throw error;
    return data;
  },
  async listReceivedForDepartment(department, limit = 30) {
    const { data, error } = await supabaseClient.from('instrument_handovers').select('*').eq('status', 'Received').eq('department', department).order('received_verified_at', { ascending: false }).limit(limit);
    if (error) throw error;
    return data;
  },
  async listPendingBalanceAll() {
    const { data, error } = await supabaseClient.from('instrument_handovers').select('*').eq('has_pending_balance', true).order('received_verified_at', { ascending: true });
    if (error) throw error;
    return data;
  },
  async updateHandoverItems(handoverId, items, hasPendingBalance) {
    return OfflineQueue.submit('update', 'instrument_handovers', { load_contents: items, has_pending_balance: hasPendingBalance }, handoverId);
  },
  async verifyHandoverReceived(id, fields) {
    return OfflineQueue.submit('update', 'instrument_handovers', fields, id);
  },
  // CSSD physically confirming what was actually received against what
  // the department claimed to submit — separate from verifyHandoverReceived
  // above, which is the DEPARTMENT'S later verification of what CSSD
  // released back to them. items is the full, updated load_contents
  // array (each item now carrying intake_qty/intake_remarks).
  async confirmHandoverIntake(id, items, hasDiscrepancy, who) {
    return OfflineQueue.submit('update', 'instrument_handovers', {
      load_contents: items,
      intake_verified_at: TrueTime.nowISO(),
      intake_verified_by_id: who.id,
      intake_verified_by_name: who.name,
      has_intake_discrepancy: hasDiscrepancy
    }, id);
  },
  async notifyIntakeDiscrepancy(id, who) {
    return OfflineQueue.submit('update', 'instrument_handovers', {
      intake_discrepancy_notified_at: TrueTime.nowISO(),
      intake_discrepancy_notified_by_id: who.id,
      intake_discrepancy_notified_by_name: who.name
    }, id);
  },
  async listHandovers({ from, to, limit } = {}) {
    let q = supabaseClient.from('instrument_handovers').select('*').order('received_at', { ascending: false });
    if (from) q = q.gte('received_at', from);
    if (to) q = q.lte('received_at', to + 'T23:59:59');
    if (limit) q = q.limit(limit);
    const { data, error } = await q;
    if (error) throw error;
    return this._attachItemSummary(data);
  },
  async listHandoversForDepartment(department, { from, to, limit } = {}) {
    let q = supabaseClient.from('instrument_handovers').select('*').eq('department', department).order('received_at', { ascending: false });
    if (from) q = q.gte('received_at', from);
    if (to) q = q.lte('received_at', to + 'T23:59:59');
    if (limit) q = q.limit(limit);
    const { data, error } = await q;
    if (error) throw error;
    return this._attachItemSummary(data);
  },

  // ---------- TEMPERATURE & HUMIDITY LOG (8th logbook) ----------
  async listTempHumidityLocations(activeOnly) {
    return cacheReadThrough('cssd_cache_th_locations' + (activeOnly ? '_active' : ''), async () => {
      let q = supabaseClient.from('temp_humidity_locations').select('*').order('sort_order');
      if (activeOnly) q = q.eq('active', true);
      const { data, error } = await q;
      if (error) throw error;
      return data;
    });
  },
  async addTempHumidityLocation(fields) {
    const { error } = await supabaseClient.from('temp_humidity_locations').insert(fields);
    if (error) throw error;
  },
  async updateTempHumidityLocation(id, fields) {
    const { error } = await supabaseClient.from('temp_humidity_locations').update(fields).eq('id', id);
    if (error) throw error;
  },
  async addTempHumidityLog(entry) {
    const serial_number = await this.generateSerialNumber('temp_humidity_logs', 'serial_number', 'TH');
    return OfflineQueue.submit('insert', 'temp_humidity_logs', { ...entry, serial_number });
  },
  async listTempHumidityLogs({ from, to, limit } = {}) {
    let q = supabaseClient.from('temp_humidity_logs').select('*').order('log_date', { ascending: false }).order('log_time', { ascending: false });
    if (from) q = q.gte('log_date', from);
    if (to) q = q.lte('log_date', to);
    if (limit) q = q.limit(limit);
    const { data, error } = await q;
    if (error) throw error;
    return data;
  },

  // ---------- CSSD HOUSEKEEPING LOG (9th logbook) ----------
  async addHousekeepingLog(entry) {
    return OfflineQueue.submit('insert', 'housekeeping_logs', entry);
  },
  async listHousekeepingLogs({ from, to, limit } = {}) {
    let q = supabaseClient.from('housekeeping_logs').select('*').order('log_date', { ascending: false }).order('created_at', { ascending: false });
    if (from) q = q.gte('log_date', from);
    if (to) q = q.lte('log_date', to);
    if (limit) q = q.limit(limit);
    const { data, error } = await q;
    if (error) throw error;
    return data;
  },

  // ---------- SCHEDULE EXCEPTIONS (holidays, breaks, closures) ----------
  async listExceptions() {
    const { data, error } = await supabaseClient.from('schedule_exceptions').select('*').order('date_from', { ascending: false });
    if (error) throw error;
    return data;
  },
  async addException(entry) {
    const { error } = await supabaseClient.from('schedule_exceptions').insert(entry);
    if (error) throw error;
  },
  async deleteException(id) {
    const { error } = await supabaseClient.from('schedule_exceptions').delete().eq('id', id);
    if (error) throw error;
  },

  // ---------- PENDING EXCEPTIONS (approval queue) ----------
  async listPendingExceptions() {
    const { data, error } = await supabaseClient.from('pending_exceptions').select('*').order('created_at', { ascending: true });
    if (error) throw error;
    return data;
  },
  async addPendingException(entry) {
    const { error } = await supabaseClient.from('pending_exceptions').insert(entry);
    if (error) throw error;
  },
  async approvePendingException(pending) {
    const { error: insErr } = await supabaseClient.from('schedule_exceptions').insert({
      exception_type: pending.exception_type,
      date_from: pending.date_from,
      date_to: pending.date_to,
      reason: pending.reason,
      created_by: pending.requested_by
    });
    if (insErr) throw insErr;
    const { error: delErr } = await supabaseClient.from('pending_exceptions').delete().eq('id', pending.id);
    if (delErr) throw delErr;
  },
  async declinePendingException(id) {
    const { error } = await supabaseClient.from('pending_exceptions').delete().eq('id', id);
    if (error) throw error;
  },

  // ---------- DUPLICATE-SUBMISSION CHECK (backlog item #13) ----------
  // Soft warning, not a block — distinct from item #2's hard block on
  // still-open entries. This is for "two people didn't realize this was
  // already done today" (RO reading, a specific test on a specific
  // machine, a brush) where multiple completed entries per day are NOT
  // normal, unlike cycles/incidents which legitimately repeat.
  async findExistingLog(table, matchFields) {
    let q = supabaseClient.from(table).select('*');
    Object.keys(matchFields).forEach(k => { q = q.eq(k, matchFields[k]); });
    const { data, error } = await q.limit(1);
    if (error) throw error;
    return (data && data.length) ? data[0] : null;
  },

  // ---------- DATA RETENTION (backlog item #9) — manual purge only ----------
  _RETENTION_TABLES: [
    { table: 'ro_water_quality', dateCol: 'log_date', label: 'RO Water Quality' },
    { table: 'equipment_downtime', dateCol: 'time_broken', label: 'Equipment Downtime' },
    { table: 'sterilizer_qa_tests', dateCol: 'date_of_test', label: 'QA Testing Log' },
    { table: 'sterilization_cycles', dateCol: 'time_start', label: 'Sterilization Cycle Log' },
    { table: 'brush_logs', dateCol: 'log_date', label: 'Cleaning Brush' },
    { table: 'instrument_maintenance', dateCol: 'created_at', label: 'Instrument Maintenance' },
    { table: 'instrument_handovers', dateCol: 'received_at', label: 'Instrument/Supplies Handover' },
    { table: 'temp_humidity_logs', dateCol: 'log_date', label: 'Temperature & Humidity' },
    { table: 'housekeeping_logs', dateCol: 'log_date', label: 'CSSD Housekeeping' }
  ],
  async countStaleLogs(cutoffDate) {
    return Promise.all(this._RETENTION_TABLES.map(async (t) => {
      const { count, error } = await supabaseClient.from(t.table).select('id', { count: 'exact', head: true }).lt(t.dateCol, cutoffDate);
      if (error) throw error;
      return { table: t.table, label: t.label, count: count || 0 };
    }));
  },
  async purgeStaleLogs(cutoffDate) {
    return Promise.all(this._RETENTION_TABLES.map(async (t) => {
      const { error, count } = await supabaseClient.from(t.table).delete({ count: 'exact' }).lt(t.dateCol, cutoffDate);
      if (error) throw error;
      return { table: t.table, label: t.label, deleted: count || 0 };
    }));
  },

  // ---------- RESET TO FRESH LAUNCH STATE (superuser only, irreversible) ----------
  // Wipes every logged entry plus historical exceptions, but deliberately
  // leaves staff, machines, RO parameters/testers, and temp/humidity
  // locations untouched — those are setup/configuration, not accumulated
  // data, and re-doing that setup isn't the point of this button. Also
  // un-launches the app so the pre-launch gate (and its Activate button)
  // shows again.
  // ---------- TIER 1: reset logged data only (keeps machines/staff/config) ----------
  async resetDataOnly() {
    const results = [];
    for (const t of this._RETENTION_TABLES) {
      const { error, count } = await supabaseClient.from(t.table).delete({ count: 'exact' }).gte(t.dateCol, '1900-01-01');
      if (error) throw new Error(`${t.label}: ${error.message}`);
      results.push({ label: t.label, deleted: count || 0 });
    }
    const { error: e1, count: c1 } = await supabaseClient.from('pending_exceptions').delete({ count: 'exact' }).gte('created_at', '1900-01-01');
    if (e1) throw new Error(`Pending Exceptions: ${e1.message}`);
    results.push({ label: 'Pending Exceptions', deleted: c1 || 0 });
    const { error: e2, count: c2 } = await supabaseClient.from('schedule_exceptions').delete({ count: 'exact' }).gte('created_at', '1900-01-01');
    if (e2) throw new Error(`Schedule Exceptions: ${e2.message}`);
    results.push({ label: 'Schedule Exceptions', deleted: c2 || 0 });
    await this.updateAppMeta({ launched: false, launch_date: null });
    return results;
  },

  // ---------- TIER 2: delete everything (data + machines/devices/config), keeps staff accounts ----------
  // Staff are deliberately kept even here — a fully empty staff table would
  // lock everyone out of the app entirely, with no way back in short of
  // direct SQL. Everything else genuinely resets to nothing.
  async deleteAllExceptStaff() {
    const results = await this.resetDataOnly();
    const configTables = [
      { table: 'machines', label: 'Machines', pk: 'id' },
      { table: 'ro_parameters', label: 'RO Parameters', pk: 'id' },
      { table: 'ro_testers', label: 'RO Testers', pk: 'id' },
      { table: 'temp_humidity_locations', label: 'Temp/Humidity Locations', pk: 'id' },
      { table: 'logbook_assignments', label: 'Logbook Assignments', pk: 'logbook' },
      { table: 'brushes', label: 'Brushes', pk: 'id' }
    ];
    for (const t of configTables) {
      const filterVal = t.pk === 'id' ? '00000000-0000-0000-0000-000000000000' : '__none__';
      const { error, count } = await supabaseClient.from(t.table).delete({ count: 'exact' }).neq(t.pk, filterVal);
      if (error) throw new Error(`${t.label}: ${error.message}`);
      results.push({ label: t.label, deleted: count || 0 });
    }
    return results;
  }
};
