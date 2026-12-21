// ============================================================
// ADMIN — superuser only. Staff accounts, machines (autoclave +
// RO), RO thresholds, logbook assignments (for missed-log
// alerts), and the Version & Updates panel.
// ============================================================

const AdminView = {
  async render() {
    const el = document.getElementById('view-admin');
    el.innerHTML = `
      <div class="page-header">
        <div>
          <div class="eyebrow">Admin</div>
          <h1>Manage Staff &amp; Settings</h1>
          <div class="desc">Superuser only.</div>
        </div>
      </div>

      <div class="section-title">Staff accounts</div>
      <div class="desc" style="margin-bottom:10px;">Add new staff directly here, or from the login screen (which requires superuser PIN authorization for someone not already in Admin).</div>
      <button class="btn btn-sm" id="btn-add-staff" style="margin-bottom:14px;">+ Add Staff</button>
      <div class="table-wrap"><table>
        <thead><tr><th>Name</th><th>Job title</th><th>Role</th><th title="May receive instruments and edit the Instrument Inventory (superusers and admins always can)">Inventory editor</th><th>PIN</th><th>Status</th><th></th></tr></thead>
        <tbody id="staff-tbody"><tr><td colspan="7" class="empty-state">Loading…</td></tr></tbody>
      </table></div>

      <div class="section-title">Archived staff <span class="hint" style="font-weight:400;color:var(--ink-soft);">(full history preserved — restore anytime)</span></div>
      <div id="archived-staff-list"><div class="card card-pad empty-state">Loading…</div></div>

      <div class="section-title">Logbook assignments <span class="hint" style="font-weight:400;color:var(--ink-soft);">(who gets flagged for missed logs)</span></div>
      <div class="card card-pad">
        <div class="form-grid" id="assignment-fields"></div>
        <div class="form-actions"><button class="btn btn-primary" id="save-assignments">Save assignments</button></div>
      </div>

      <div class="section-title">Holiday &amp; closure exceptions <button class="btn btn-sm" id="btn-add-exception" style="margin-left:auto;">+ Add exception</button></div>
      <div class="desc" style="margin-bottom:10px;">Any date range here is excluded from missed-log tracking and KPI denominators — on top of weekends, which are always excluded.</div>
      <div class="table-wrap"><table>
        <thead><tr><th>Type</th><th>From</th><th>To</th><th>Reason</th><th></th></tr></thead>
        <tbody id="exception-tbody"><tr><td colspan="5" class="empty-state">Loading…</td></tr></tbody>
      </table></div>

      <div class="section-title">Machines <button class="btn btn-sm" id="btn-add-machine" style="margin-left:auto;">+ Add machine</button></div>
      <div class="table-wrap"><table>
        <thead><tr><th>Machine ID</th><th>Type</th><th>Label</th><th>Scheduled hrs/day</th><th>QA tests</th><th>Status</th><th></th></tr></thead>
        <tbody id="machine-tbody"><tr><td colspan="7" class="empty-state">Loading…</td></tr></tbody>
      </table></div>

      <div class="section-title">RO water quality parameters <span class="hint" style="font-weight:400;color:var(--ink-soft);">Conductivity/TDS/pH are always on; the rest activate on a need-to-basis</span></div>
      <div class="table-wrap"><table>
        <thead><tr><th>Parameter</th><th>Unit</th><th>Limit</th><th>Standard</th><th>Active</th><th></th></tr></thead>
        <tbody id="ro-param-tbody"><tr><td colspan="6" class="empty-state">Loading…</td></tr></tbody>
      </table></div>
      <button class="btn btn-sm" id="btn-add-ro-param" style="margin-top:10px;">+ Add a parameter</button>

      <div class="section-title">RO testers <span class="hint" style="font-weight:400;color:var(--ink-soft);">the testing device/kit catalog</span></div>
      <div class="table-wrap"><table>
        <thead><tr><th>Name</th><th>Model</th><th>Make</th><th>Active</th><th></th></tr></thead>
        <tbody id="ro-tester-tbody"><tr><td colspan="5" class="empty-state">Loading…</td></tr></tbody>
      </table></div>
      <button class="btn btn-sm" id="btn-add-ro-tester" style="margin-top:10px;">+ Add a tester</button>

      <div class="section-title">Temperature &amp; humidity locations</div>
      <div class="table-wrap"><table>
        <thead><tr><th>Location</th><th>Temp range (°C)</th><th>Humidity range (%)</th><th>Active</th><th></th></tr></thead>
        <tbody id="th-loc-tbody"><tr><td colspan="5" class="empty-state">Loading…</td></tr></tbody>
      </table></div>
      <button class="btn btn-sm" id="btn-add-th-location" style="margin-top:10px;">+ Add a location</button>

      <div class="section-title">Logbook schedules</div>
      <div class="card card-pad">
        <div style="font-weight:700;font-size:13px;margin-bottom:10px;">QA Testing — expected day per machine</div>
        <div id="qa-schedule-list" style="display:flex;flex-direction:column;gap:8px;margin-bottom:20px;">Loading…</div>
        <div style="font-weight:700;font-size:13px;margin-bottom:4px;">RO Water Quality — expected cadence per parameter</div>
        <div class="hint" style="margin-bottom:10px;">Per AAMI ST108 Annex G, different parameters have different real-world cadences — fully editable, nothing is fixed in the app itself.</div>
        <div id="ro-schedule-list" style="display:flex;flex-direction:column;gap:8px;">Loading…</div>
      </div>

      <div class="section-title">Offline sync <span class="hint" style="font-weight:400;color:var(--ink-soft);">(backlog #11)</span></div>
      <div class="card card-pad" id="sync-issues-panel">Loading…</div>

      <div class="section-title">Data retention</div>
      <div class="card card-pad" id="retention-panel">Loading…</div>

      <div class="section-title">Department Accounts <span class="hint" style="font-weight:400;">external ER/OPD/OR/Ward staff — reassign if someone transfers or registered under the wrong department</span></div>
      <div class="card card-pad" id="dept-accounts-panel">Loading…</div>

      ${Auth.currentStaff.role === 'superuser' ? `
      <div class="section-title">Inventory privileges <span class="hint" style="font-weight:400;">who may do what in the Instrument Inventory — superuser only</span></div>
      <div class="card card-pad" id="inv-privs-panel">Loading…</div>
      <div class="section-title">Handover clean-up <span class="hint" style="font-weight:400;">superuser only</span></div>
      <div class="card card-pad" id="handover-cleanup-panel">Loading…</div>` : ''}

      <div class="section-title">DTR Reconciliation <span class="hint" style="font-weight:400;">GreatDay monthly attendance import</span></div>
      <div class="card card-pad" id="dtr-import-panel">Loading…</div>

      <div class="section-title">Schedule Overview <span class="hint" style="font-weight:400;">audit-friendly visual of what's expected, and when</span></div>
      <div class="card card-pad" id="schedule-overview-panel">Loading…</div>

      ${Auth.currentStaff.name === 'Ralp' ? `
      <div class="section-title">Alarm Sound <span class="hint" style="font-weight:400;">this device only</span></div>
      <div class="card card-pad" style="display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;">
        <div>
          <div style="font-weight:700;">Mute alarm sound, voice &amp; vibration</div>
          <div class="hint" style="margin-top:4px;max-width:480px;">For monitoring on a device where you don't want to hear every exposure/BI alarm — the red glow and alert box still show here, just silently. This only affects this specific device, not anyone else's.</div>
        </div>
        <label class="switch">
          <input type="checkbox" id="alarm-mute-toggle">
          <span class="switch-slider"></span>
        </label>
      </div>
      ` : ''}

      <div class="section-title">Alarm Snooze Duration</div>
      <div class="card card-pad" style="display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;">
        <div>
          <div style="font-weight:700;">Minutes before an acknowledged alarm resumes</div>
          <div class="hint" style="margin-top:4px;max-width:480px;">Muting an alarm silences it for this long — if the cycle/BI result is still unresolved once that time passes, it sounds again. Applies app-wide, for everyone.</div>
        </div>
        <div style="display:flex;align-items:center;gap:8px;">
          <input type="number" id="alarm-snooze-input" min="1" max="60" style="width:70px;text-align:center;">
          <span class="hint">minutes</span>
          <button class="btn btn-sm" id="alarm-snooze-save">Save</button>
        </div>
      </div>

      <div class="section-title">Voice Settings <span class="hint" style="font-weight:400;">this device only</span></div>
      <div class="card card-pad">
        <div class="hint" style="margin-bottom:10px;max-width:520px;">Scans this specific browser/device for every voice it has installed — availability genuinely differs machine to machine. By default the app auto-picks Aria, or the closest match it can find; you can override that here for this device specifically.</div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <select id="voice-select" style="min-width:260px;max-width:100%;"><option value="">Loading voices…</option></select>
          <button class="btn btn-sm" id="voice-save">Save for this device</button>
          <button class="btn btn-sm" id="voice-test">▶ Test</button>
        </div>
        <div class="hint" style="margin-top:8px;" id="voice-current-label"></div>
      </div>

      <div class="section-title">Version &amp; Updates</div>
      <div class="card card-pad" id="version-panel">Loading…</div>

      <div class="section-title">Audit Log <span class="hint" style="font-weight:400;">who did each sensitive admin action — append-only, newest first</span></div>
      <div class="card card-pad" id="audit-log-panel">Loading…</div>

      <div class="section-title" style="color:var(--red);">Danger Zone</div>
      <div class="card card-pad" style="border-color:rgba(196,67,46,0.4);margin-bottom:12px;">
        <div style="font-weight:700;margin-bottom:6px;">Tier 1 — Delete Logged Data Only</div>
        <div class="hint" style="margin-bottom:14px;">Deletes every logged entry across all 9 logbooks, plus pending/schedule exceptions, and un-launches the app. Machines, staff, and configuration (RO parameters, testers, locations) are kept exactly as they are. This cannot be undone.</div>
        <button class="btn btn-danger" id="btn-reset-data">Delete Logged Data Only</button>
      </div>
      <div class="card card-pad" style="border-color:rgba(196,67,46,0.4);">
        <div style="font-weight:700;margin-bottom:6px;">Tier 2 — Delete All</div>
        <div class="hint" style="margin-bottom:14px;">Everything in Tier 1, plus every machine, RO parameter, RO tester, Temp/Humidity location, logbook assignment, and registered brush — a true factory reset. Staff accounts are kept, so someone can still log in afterward to rebuild the setup. This cannot be undone.</div>
        <button class="btn btn-danger" id="btn-reset-all">Delete All</button>
      </div>
    `;

    document.getElementById('btn-add-machine').addEventListener('click', () => this._machineModal());
    document.getElementById('btn-add-exception').addEventListener('click', () => this._addExceptionModal());
    document.getElementById('btn-reset-data').addEventListener('click', () => this._openResetModal('data'));
    document.getElementById('btn-reset-all').addEventListener('click', () => this._openResetModal('all'));
    this._loadRoParams();
    this._loadRoTesters();
    this._loadThLocations();
    this._loadSchedules();
    document.getElementById('btn-add-ro-param').addEventListener('click', () => this._roParamModal());
    document.getElementById('btn-add-ro-tester').addEventListener('click', () => this._roTesterModal());
    document.getElementById('btn-add-th-location').addEventListener('click', () => this._thLocationModal());
    document.getElementById('save-assignments').addEventListener('click', () => this._saveAssignments());
    document.getElementById('btn-add-staff').addEventListener('click', () => this._addStaffModal());

    this._loadStaff();
    this._loadArchivedStaff();
    this._loadAssignments();
    this._loadExceptions();
    this._loadMachines();
    this._loadSyncIssues();
    this._loadRetentionPanel();
    this._loadDeptAccounts();
    this._loadHandoverCleanup();
    this._loadInvPrivileges();
    this._applyTabs();
    this._loadAuditLog();
    const muteToggle = document.getElementById('alarm-mute-toggle');
    if (muteToggle) {
      muteToggle.checked = Alarm.isMuted();
      muteToggle.addEventListener('change', (e) => {
        Alarm.setMuted(e.target.checked);
        UI.toast(e.target.checked ? 'Alarm sound muted on this device' : 'Alarm sound unmuted on this device');
      });
    }
    document.getElementById('alarm-snooze-input').value = Alarm.snoozeMinutes;
    document.getElementById('alarm-snooze-save').addEventListener('click', async () => {
      const val = parseInt(document.getElementById('alarm-snooze-input').value, 10);
      if (!val || val < 1 || val > 60) { UI.toast('Enter a number between 1 and 60', true); return; }
      const was = Alarm.snoozeMinutes;
      const r = await AuditLog.superuserAction('Change Alarm Snooze', { action: 'settings.alarm_snooze', targetType: 'setting', targetLabel: 'Alarm snooze minutes', details: { from: was, to: val } },
        () => DB.updateAppMeta({ alarm_snooze_minutes: val }));
      if (!r) return;
      if (!r.ok) { document.getElementById('alarm-snooze-input').value = was; return; }
      Alarm.snoozeMinutes = val; // takes effect immediately, no refresh needed
      UI.toast(`Snooze duration set to ${val} minute${val === 1 ? '' : 's'}`);
    });
    this._loadVoiceOptions();
    document.getElementById('voice-save').addEventListener('click', () => {
      const chosen = document.getElementById('voice-select').value;
      if (chosen) localStorage.setItem('cssd_alarm_voice_override', chosen);
      else localStorage.removeItem('cssd_alarm_voice_override');
      Alarm._preferredVoice = null; // clear the cache so the new choice actually takes effect right away, not just after a refresh
      this._updateVoiceCurrentLabel();
      UI.toast(chosen ? `This device will now use ${chosen}` : 'Reset to automatic voice selection');
    });
    document.getElementById('voice-test').addEventListener('click', () => {
      const chosen = document.getElementById('voice-select').value;
      const voices = window.speechSynthesis ? window.speechSynthesis.getVoices() : [];
      const testVoice = chosen ? voices.find(v => v.name === chosen) : Alarm._getVoice();
      Alarm._tone();
      const utterance = new SpeechSynthesisUtterance('This is a test of the alarm voice, Autoclave A C dash 0 1, exposure time is complete');
      if (testVoice) utterance.voice = testVoice;
      utterance.rate = 0.95; utterance.volume = 1;
      setTimeout(() => window.speechSynthesis.speak(utterance), 1700);
    });
    DtrImport.render();
    this._loadScheduleOverview();
    this._loadVersionPanel();
  },

  // Scanning voices is inherently async in some browsers — the first
  // call to getVoices() can return an empty list, with the real list
  // only arriving once the voiceschanged event fires. Handles both:
  // populates immediately with whatever's available, then re-populates
  // if the event fires with a fuller list afterward.
  _loadVoiceOptions() {
    const populate = () => {
      if (!window.speechSynthesis) return;
      const voices = window.speechSynthesis.getVoices();
      if (voices.length === 0) return; // wait for voiceschanged instead
      const sel = document.getElementById('voice-select');
      if (!sel) return; // navigated away before voices finished loading
      const saved = localStorage.getItem('cssd_alarm_voice_override') || '';
      sel.innerHTML = `<option value="">— Automatic (app picks the best match) —</option>` +
        voices.map(v => `<option value="${UI.escapeHtml(v.name)}" ${v.name === saved ? 'selected' : ''}>${UI.escapeHtml(v.name)} (${UI.escapeHtml(v.lang)})</option>`).join('');
      this._updateVoiceCurrentLabel();
    };
    populate();
    window.speechSynthesis.onvoiceschanged = () => { Alarm._preferredVoice = null; populate(); };
  },

  _updateVoiceCurrentLabel() {
    const el = document.getElementById('voice-current-label');
    if (!el) return;
    const voice = Alarm._getVoice();
    el.textContent = voice ? `Currently speaking as: ${voice.name}` : 'Currently speaking as: browser default (nothing matched on this device)';
  },

  // ---------------- STAFF ----------------
  async _loadStaff() {
    const tbody = document.getElementById('staff-tbody');
    try {
      const rows = await DB.listActiveStaffAll();
      if (rows.length === 0) { tbody.innerHTML = `<tr><td colspan="7" class="empty-state">No active staff.</td></tr>`; return; }
      // null = the inventory tables are not installed yet (or unreachable): the tick is shown disabled.
      let editors = null;
      try { editors = await DB.listInventoryEditors(); } catch (_) { editors = null; }
      tbody.innerHTML = rows.map(s => `
        <tr>
          <td><strong>${UI.escapeHtml(s.name)}</strong></td>
          <td>${UI.escapeHtml(s.job_title) || '—'}</td>
          <td>
            <select data-role-select="${s.id}" ${s.id === Auth.currentStaff.id ? 'disabled title="Can\'t change your own role here"' : ''}>
              <option value="user" ${s.role === 'user' ? 'selected' : ''}>User</option>
              <option value="admin" ${s.role === 'admin' ? 'selected' : ''}>Admin</option>
              <option value="superuser" ${s.role === 'superuser' ? 'selected' : ''}>Superuser</option>
              <option value="inventory_encoder" ${s.role === 'inventory_encoder' ? 'selected' : ''}>Inventory encoder</option>
            </select>
          </td>
          <td>${s.role === 'user'
            ? `<label style="white-space:nowrap;"><input type="checkbox" data-inv-editor="${s.id}" ${editors && editors.includes(s.id) ? 'checked' : ''} ${editors ? '' : 'disabled title="Install sql/migration_inventory_1.sql first"'}> can edit</label>`
            : (s.role === 'inventory_encoder' ? '<span class="hint">data entry only</span>' : '<span class="hint">always (role)</span>')}</td>
          <td>${s.pin_changed ? '<span class="badge badge-pass">Custom PIN</span>' : '<span class="badge badge-worn">Default PIN</span>'}</td>
          <td><span class="badge badge-pass">Active</span></td>
          <td style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn btn-sm" data-edit="${s.id}">Edit</button>
            <button class="btn btn-sm" data-reset="${s.id}" data-name="${UI.escapeHtml(s.name)}">Reset PIN</button>
            ${s.id !== Auth.currentStaff.id ? `<button class="btn btn-sm btn-danger" data-deactivate="${s.id}">Archive</button>` : ''}
          </td>
        </tr>
      `).join('');
      // Every staff/PIN/role action below needs a superuser to pick their
      // own name and enter their own PIN (shared device — the person
      // logged in is not necessarily the person acting), and is written to
      // the audit log first. See js/audit-log.js.
      tbody.querySelectorAll('[data-role-select]').forEach(sel => {
        sel.dataset.prev = sel.value;
        sel.addEventListener('change', async () => {
          const person = rows.find(r => r.id === sel.dataset.roleSelect);
          const prevRole = sel.dataset.prev, newRole = sel.value;
          const r = await AuditLog.superuserAction('Change Role', {
            action: 'staff.change_role', targetType: 'staff', targetId: person.id, targetLabel: person.name,
            details: { from: prevRole, to: newRole }
          }, () => DB.updateStaff(person.id, { role: newRole }));
          if (!r || !r.ok) { sel.value = prevRole; return; }
          sel.dataset.prev = newRole;
          UI.toast('Role updated'); this._refreshNav();
        });
      });
      tbody.querySelectorAll('[data-inv-editor]').forEach(cb => cb.addEventListener('change', async () => {
        const person = rows.find(r => r.id === cb.dataset.invEditor), on = cb.checked;
        const r = await AuditLog.superuserAction(on ? 'Make inventory editor' : 'Remove inventory editor', {
          action: on ? 'inventory.editor_grant' : 'inventory.editor_revoke', targetType: 'staff', targetId: person.id, targetLabel: person.name
        }, (who) => DB.setInventoryEditor(person.id, on, who.name));
        if (!r || !r.ok) { cb.checked = !on; return; }
        UI.toast(on ? `${person.name} can now edit the inventory` : `${person.name} can no longer edit the inventory`);
      }));
      tbody.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => this._editStaffModal(rows.find(r => r.id === b.dataset.edit))));
      tbody.querySelectorAll('[data-reset]').forEach(b => b.addEventListener('click', async () => {
        if (!confirm(`Reset ${b.dataset.name}'s PIN to the default (${DEFAULT_PIN})? This also clears their security questions — they'll set new ones next time they log in.`)) return;
        const r = await AuditLog.superuserAction('Reset PIN', {
          action: 'staff.reset_pin', targetType: 'staff', targetId: b.dataset.reset, targetLabel: b.dataset.name
        }, (who) => DB.adminResetPin(who, b.dataset.reset));
        if (!r || !r.ok) return;
        UI.toast('PIN reset to default'); this._loadStaff();
      }));
      tbody.querySelectorAll('[data-deactivate]').forEach(b => b.addEventListener('click', async () => {
        if (!confirm('Archive this staff account? They\'ll no longer be able to log in, but their full log history and compliance record stay intact under Archived Staff below, and you can restore them anytime.')) return;
        const person = rows.find(x => x.id === b.dataset.deactivate);
        const r = await AuditLog.superuserAction('Archive Staff', {
          action: 'staff.archive', targetType: 'staff', targetId: b.dataset.deactivate, targetLabel: person ? person.name : null
        }, () => DB.deactivateStaff(b.dataset.deactivate));
        if (!r || !r.ok) return;
        UI.toast('Staff archived');
        this._loadStaff(); this._loadArchivedStaff(); this._loadAssignments();
      }));
    } catch (e) {
      tbody.innerHTML = `<tr><td colspan="7" class="empty-state">Couldn't load staff.</td></tr>`;
    }
  },

  _addStaffModal(pre = {}) {
    const modal = UI.showModal(`
      <h3>Add Staff</h3>
      <div class="field" style="margin:12px 0;"><label>Full name</label><input type="text" id="as-name" value="${UI.escapeHtml(pre.name || '')}"></div>
      <div class="field" style="margin-bottom:10px;"><label>Job title <span class="hint">optional</span></label><input type="text" id="as-title" placeholder="e.g. SPD Tech" value="${UI.escapeHtml(pre.job_title || '')}"></div>
      <div class="field" style="margin-bottom:10px;"><label>Role</label>
        <select id="as-role">
          <option value="user">User — logbook data entry only</option>
          <option value="admin">Admin — + KPI reports</option>
          <option value="superuser">Superuser — full access</option>
          <option value="inventory_encoder">Inventory encoder — Instrument Inventory data entry only</option>
        </select>
      </div>
      <div class="form-grid" style="margin-bottom:12px;">
        <div class="field"><label>Shift start <span class="hint">optional</span></label><input type="time" id="as-shift-start" value="${pre.shift_start || ''}"></div>
        <div class="field"><label>Shift end <span class="hint">optional</span></label><input type="time" id="as-shift-end" value="${pre.shift_end || ''}"></div>
      </div>
      <div class="default-pin-hint">The new account starts on the default PIN (${DEFAULT_PIN}) — they'll set their own PIN and security questions the first time they log in.</div>
      <div class="modal-actions">
        <button class="btn" id="as-cancel">Cancel</button>
        <button class="btn btn-primary" id="as-save">Create account</button>
      </div>
    `);
    if (pre.role) modal.querySelector('#as-role').value = pre.role;
    modal.querySelector('#as-cancel').addEventListener('click', () => UI.closeModal());
    modal.querySelector('#as-save').addEventListener('click', async () => {
      const name = modal.querySelector('#as-name').value.trim();
      if (!name) { UI.toast('Enter a name', true); return; }
      const fields = {
        name,
        job_title: modal.querySelector('#as-title').value.trim() || null,
        role: modal.querySelector('#as-role').value,
        shift_start: modal.querySelector('#as-shift-start').value || null,
        shift_end: modal.querySelector('#as-shift-end').value || null
      };
      // Close first (one modal at a time — bug pattern #17), then ask a
      // superuser to confirm. If they cancel, reopen with what was typed.
      UI.closeModal();
      const r = await AuditLog.superuserAction('Create Account', {
        action: 'staff.add', targetType: 'staff', targetLabel: name, details: { role: fields.role, job_title: fields.job_title }
      }, (who) => DB.createAccount(fields, who));
      if (!r) { this._addStaffModal({ name, job_title: fields.job_title || '', role: fields.role, shift_start: fields.shift_start || '', shift_end: fields.shift_end || '' }); return; }
      if (!r.ok) return;
      UI.toast(`Account created for ${name} (default PIN ${DEFAULT_PIN})`);
      this._loadStaff();
    });
  },

  // ---------------- ARCHIVED STAFF (backlog item #8) ----------------
  async _loadArchivedStaff() {
    const wrap = document.getElementById('archived-staff-list');
    try {
      const all = await DB.listAllStaff();
      const archived = all.filter(s => !s.active);
      if (archived.length === 0) {
        wrap.innerHTML = `<div class="card card-pad empty-state">No archived staff.</div>`;
        return;
      }
      wrap.innerHTML = archived.map(s => `
        <div class="card card-pad" style="margin-bottom:10px;display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;" id="archived-row-${s.id}">
          <div>
            <strong>${UI.escapeHtml(s.name)}</strong>
            <span class="hint" style="margin-left:6px;">${UI.escapeHtml(s.job_title) || '—'}</span>
            <div style="font-size:12px;color:var(--ink-soft);margin-top:4px;" id="archived-stats-${s.id}">Loading history…</div>
          </div>
          <button class="btn btn-sm btn-primary" data-restore="${s.id}">Restore</button>
        </div>
      `).join('');
      wrap.querySelectorAll('[data-restore]').forEach(b => b.addEventListener('click', async () => {
        const person = archived.find(x => x.id === b.dataset.restore);
        const r = await AuditLog.superuserAction('Restore Staff', {
          action: 'staff.restore', targetType: 'staff', targetId: b.dataset.restore, targetLabel: person ? person.name : null
        }, () => DB.activateStaff(b.dataset.restore));
        if (!r || !r.ok) return;
        UI.toast('Staff restored');
        this._loadStaff(); this._loadArchivedStaff();
      }));
      // Compliance %/log counts loaded per-row after render so a slow one doesn't block the list.
      archived.forEach(async (s) => {
        const statEl = document.getElementById(`archived-stats-${s.id}`);
        if (!statEl) return;
        try {
          const [compliance, logCount] = await Promise.all([
            MissedLogs.computePersonal(s.id, 30),
            DB.countStaffLogs(s.id)
          ]);
          const complianceText = compliance.totalExpected > 0 ? `${compliance.compliancePct}% compliance (last 30 working days)` : 'No individually-tracked logbook history';
          statEl.textContent = `${complianceText} · ${logCount} total log${logCount === 1 ? '' : 's'} across all logbooks`;
        } catch (e) {
          statEl.textContent = 'Couldn\'t load history';
        }
      });
    } catch (e) {
      wrap.innerHTML = `<div class="card card-pad empty-state">Couldn't load archived staff.</div>`;
    }
  },

  _refreshNav() {
    // Role changes for the currently-logged-in user take effect next login (kept simple/predictable).
  },

  _editStaffModal(s, pre) {
    const v = pre || { job_title: s.job_title || '', shift_start: s.shift_start ? s.shift_start.slice(0,5) : '', shift_end: s.shift_end ? s.shift_end.slice(0,5) : '' };
    const modal = UI.showModal(`
      <h3>Edit — ${UI.escapeHtml(s.name)}</h3>
      <div class="field" style="margin:12px 0;"><label>Job title</label><input type="text" id="es-title" value="${UI.escapeHtml(v.job_title)}"></div>
      <div class="form-grid" style="margin-bottom:4px;">
        <div class="field"><label>Shift start</label><input type="time" id="es-shift-start" value="${v.shift_start}"></div>
        <div class="field"><label>Shift end</label><input type="time" id="es-shift-end" value="${v.shift_end}"></div>
      </div>
      <div class="modal-actions">
        <button class="btn" id="es-cancel">Cancel</button>
        <button class="btn btn-primary" id="es-save">Save</button>
      </div>
    `);
    modal.querySelector('#es-cancel').addEventListener('click', () => UI.closeModal());
    modal.querySelector('#es-save').addEventListener('click', async () => {
      const fields = {
        job_title: modal.querySelector('#es-title').value.trim() || null,
        shift_start: modal.querySelector('#es-shift-start').value || null,
        shift_end: modal.querySelector('#es-shift-end').value || null
      };
      UI.closeModal();
      const r = await AuditLog.superuserAction('Edit Staff', {
        action: 'staff.edit', targetType: 'staff', targetId: s.id, targetLabel: s.name,
        details: {
          before: { job_title: s.job_title || null, shift_start: s.shift_start || null, shift_end: s.shift_end || null },
          after: fields
        }
      }, () => DB.updateStaff(s.id, fields));
      if (!r) { this._editStaffModal(s, { job_title: fields.job_title || '', shift_start: fields.shift_start || '', shift_end: fields.shift_end || '' }); return; }
      if (!r.ok) return;
      UI.toast('Updated'); this._loadStaff();
    });
  },

  // ---------------- ASSIGNMENTS ----------------
  async _loadAssignments() {
    const wrap = document.getElementById('assignment-fields');
    try {
      const [assignments, staff] = await Promise.all([DB.listAssignments(), DB.listActiveStaff()]);
      const RANK_LABELS = { 1: 'Primary', 2: 'Secondary', 3: 'Tertiary' };
      wrap.innerHTML = Object.keys(LOGBOOK_LABELS).map(key => `
        <div class="field field-full" style="margin-bottom:12px;">
          <label>${LOGBOOK_LABELS[key]} <span class="hint">any active staff can still log this regardless of rank — this just sets who's accountable by default</span></label>
          <div class="form-grid">
            ${[1, 2, 3].map(rank => {
              const current = assignments.find(a => a.logbook === key && a.priority_rank === rank);
              return `
                <div class="field">
                  <label class="hint">${RANK_LABELS[rank]}</label>
                  <select data-assign="${key}" data-rank="${rank}">
                    <option value="">—</option>
                    ${staff.map(s => `<option value="${s.id}" ${current && current.staff_id === s.id ? 'selected' : ''}>${UI.escapeHtml(s.name)}</option>`).join('')}
                  </select>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `).join('');
    } catch (e) {
      wrap.innerHTML = `<div class="empty-state">Couldn't load assignments.</div>`;
    }
  },

  // ---------------- PIN + AUDIT HELPERS (P2) ----------------
  // Remember what is typed in an open modal, so it can be put back if the
  // PIN prompt is cancelled or the action fails (one modal at a time: the
  // form has to close before the PIN pad opens).
  _snap(modal) {
    return Array.from(modal.querySelectorAll('input, select, textarea')).map(el => (el.type === 'checkbox' || el.type === 'radio') ? el.checked : el.value);
  },
  _restore(modal, snap) {
    modal.querySelectorAll('input, select, textarea').forEach((el, i) => {
      if (i >= snap.length) return;
      if (el.type === 'checkbox' || el.type === 'radio') { if (el.checked !== snap[i]) { el.checked = snap[i]; el.dispatchEvent(new Event('change')); } }
      else { el.value = snap[i]; if (el.tagName === 'SELECT') el.dispatchEvent(new Event('change')); }
    });
  },
  // Superuser PIN + audit row for an admin change made from a modal form.
  // Reopens the form with its typed values if cancelled or failed.
  async _gatedModal(modal, reopen, label, info, fn, done) {
    const snap = this._snap(modal);
    UI.closeModal();
    const r = await AuditLog.superuserAction(label, info, fn);
    if (r && r.ok) { if (done) done(r); return r; }
    reopen();
    const m = document.getElementById('active-modal');
    if (m) this._restore(m, snap);
    return r;
  },
  // Same, for a control that saves the moment it is changed (a select).
  // Puts the control back to its previous value if cancelled or failed.
  async _gatedChange(control, revert, label, info, fn, done) {
    const r = await AuditLog.superuserAction(label, info, fn);
    if (r && r.ok) { if (done) done(r); return r; }
    revert();
    return r;
  },

  async _saveAssignments() {
    const selects = Array.from(document.querySelectorAll('[data-assign]'));
    const was = sel => { const o = Array.from(sel.options).find(x => x.defaultSelected); return o ? o.value : ''; };
    const changed = selects.filter(sel => sel.value !== was(sel));
    if (!changed.length) { UI.toast('No changes to save'); return; }
    const label = sel => (sel.options[sel.selectedIndex] || {}).text || '(none)';
    const r = await AuditLog.superuserAction('Save Logbook Assignments', {
      action: 'assignments.save', targetType: 'assignments', targetLabel: changed.length + ' assignment(s)',
      details: { changes: changed.map(sel => ({ logbook: sel.dataset.assign, rank: parseInt(sel.dataset.rank, 10), from: (Array.from(sel.options).find(o => o.value === was(sel)) || {}).text || '(none)', to: label(sel) })) }
    }, async () => {
      for (const sel of selects) await DB.setAssignment(sel.dataset.assign, parseInt(sel.dataset.rank, 10), sel.value || null);
    });
    if (r && r.ok) { UI.toast('Assignments saved'); this._loadAssignments && this._loadAssignments(); }
  },

  // ---------------- EXCEPTIONS ----------------
  async _loadExceptions() {
    const tbody = document.getElementById('exception-tbody');
    try {
      const rows = await DB.listExceptions();
      if (rows.length === 0) { tbody.innerHTML = `<tr><td colspan="5" class="empty-state">No exceptions set — every weekday is treated as a working day.</td></tr>`; return; }
      tbody.innerHTML = rows.map(ex => `
        <tr>
          <td>${UI.escapeHtml(ex.exception_type)}</td>
          <td>${UI.fmtDate(ex.date_from)}</td>
          <td>${UI.fmtDate(ex.date_to)}</td>
          <td>${UI.escapeHtml(ex.reason) || '—'}</td>
          <td><button class="btn btn-sm btn-danger" data-del-exception="${ex.id}">Remove</button></td>
        </tr>
      `).join('');
      tbody.querySelectorAll('[data-del-exception]').forEach(b => b.addEventListener('click', async () => {
        if (!confirm('Remove this exception? Dates in this range will count as working days again.')) return;
        const ex = rows.find(x => x.id === b.dataset.delException);
        const r = await AuditLog.superuserAction('Remove Schedule Exception', {
          action: 'exception.remove', targetType: 'schedule_exception', targetId: b.dataset.delException,
          targetLabel: ex ? `${ex.exception_type} ${ex.date_from} to ${ex.date_to}` : null,
          details: ex ? { type: ex.exception_type, date_from: ex.date_from, date_to: ex.date_to, reason: ex.reason || null, created_by: ex.created_by || null } : null
        }, () => DB.deleteException(b.dataset.delException));
        if (!r || !r.ok) return;
        UI.toast('Exception removed'); this._loadExceptions();
      }));
    } catch (e) {
      tbody.innerHTML = `<tr><td colspan="5" class="empty-state">Couldn't load exceptions.</td></tr>`;
    }
  },

  _addExceptionModal(pre = {}) {
    const modal = UI.showModal(`
      <h3>Add exception</h3>
      <div class="field" style="margin:12px 0;"><label>Type</label>
        <select id="ex-type"><option>Holiday</option><option>December Break</option><option>Maintenance</option><option>Quarantine Closure</option><option>Other</option></select>
      </div>
      <div class="form-grid" style="margin-bottom:10px;">
        <div class="field"><label>From</label><input type="date" id="ex-from" value="${pre.from || UI.todayStr()}"></div>
        <div class="field"><label>To</label><input type="date" id="ex-to" value="${pre.to || UI.todayStr()}"></div>
      </div>
      <div class="field"><label>Reason</label><textarea id="ex-reason" placeholder="e.g. Christmas–New Year department closure">${UI.escapeHtml(pre.reason || '')}</textarea></div>
      <div class="modal-actions">
        <button class="btn" id="ex-cancel">Cancel</button>
        <button class="btn btn-primary" id="ex-save">Add exception</button>
      </div>
    `);
    if (pre.type) modal.querySelector('#ex-type').value = pre.type;
    modal.querySelector('#ex-cancel').addEventListener('click', () => UI.closeModal());
    modal.querySelector('#ex-save').addEventListener('click', async () => {
      const from = modal.querySelector('#ex-from').value, to = modal.querySelector('#ex-to').value;
      if (!from || !to || to < from) { UI.toast('Pick a valid date range', true); return; }
      const type = modal.querySelector('#ex-type').value;
      const reason = modal.querySelector('#ex-reason').value || null;
      UI.closeModal();
      // An exception excuses missed logs, so it is attributed to the
      // superuser who confirmed it, not to whoever's session is open.
      const r = await AuditLog.superuserAction('Add Schedule Exception', {
        action: 'exception.add', targetType: 'schedule_exception', targetLabel: `${type} ${from} to ${to}`,
        reason, details: { type, date_from: from, date_to: to }
      }, (who) => DB.addException({ exception_type: type, date_from: from, date_to: to, reason, created_by: who.name }));
      if (!r) { this._addExceptionModal({ type, from, to, reason: reason || '' }); return; }
      if (!r.ok) return;
      UI.toast('Exception added'); this._loadExceptions();
    });
  },

  // ---------------- MACHINES ----------------
  async _loadMachines() {
    const tbody = document.getElementById('machine-tbody');
    try {
      const rows = await DB.listAllMachines();
      this._machinesCache = rows;
      if (rows.length === 0) { tbody.innerHTML = `<tr><td colspan="7" class="empty-state">No machines yet.</td></tr>`; return; }
      const typeLabel = { ro: 'RO System', flash_sterilizer: 'Flash Sterilizer', autoclave: 'Autoclave', facility_equipment: 'Facility Equipment' };
      tbody.innerHTML = rows.map(m => `
        <tr>
          <td><strong>${UI.escapeHtml(m.machine_id)}</strong></td>
          <td>${typeLabel[m.machine_type] || m.machine_type}</td>
          <td>${UI.escapeHtml(m.label) || '—'}</td>
          <td class="mono">${m.scheduled_hours_per_day}</td>
          <td>${(m.applicable_tests || []).length ? m.applicable_tests.map(t => `<span class="badge badge-open" style="margin-right:4px;">${UI.escapeHtml(t)}</span>`).join('') : '<span class="hint">—</span>'}</td>
          <td>${m.active ? '<span class="badge badge-pass">Active</span>' : '<span class="badge badge-fail">Inactive</span>'}</td>
          <td style="white-space:nowrap;">
            <button class="btn btn-sm" data-edit="${m.id}">Edit</button>
            <button class="btn btn-sm" data-toggle="${m.id}" data-active="${m.active}">${m.active ? 'Deactivate' : 'Activate'}</button>
          </td>
        </tr>
      `).join('');
      tbody.querySelectorAll('[data-toggle]').forEach(b => b.addEventListener('click', async () => {
        const m = this._machinesCache.find(x => x.id === b.dataset.toggle) || {};
        const to = b.dataset.active !== 'true';
        const r = await AuditLog.superuserAction(to ? 'Activate Machine' : 'Deactivate Machine',
          { action: to ? 'machine.activate' : 'machine.deactivate', targetType: 'machine', targetId: b.dataset.toggle, targetLabel: m.machine_id },
          () => DB.setMachineActive(b.dataset.toggle, to));
        if (r && r.ok) this._loadMachines();
      }));
      tbody.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => {
        const machine = this._machinesCache.find(x => x.id === b.dataset.edit);
        if (machine) this._machineModal(machine);
      }));
    } catch (e) { tbody.innerHTML = `<tr><td colspan="7" class="empty-state">Couldn't load machines.</td></tr>`; }
  },

  _machineModal(existing) {
    const isEdit = !!existing;
    const currentTests = (existing && existing.applicable_tests) || ['Bowie-Dick', 'BI', 'Dummy'];
    const modal = UI.showModal(`
      <h3>${isEdit ? 'Edit machine' : 'Add machine'}</h3>
      <div class="field" style="margin:12px 0;"><label>Machine ID</label><input type="text" id="new-machine-id" placeholder="e.g. AC-02 or RO-02" value="${isEdit ? UI.escapeHtml(existing.machine_id) : ''}" ${isEdit ? 'disabled' : ''}></div>
      <div class="field" style="margin-bottom:12px;"><label>Type</label>
        <select id="new-machine-type">
          <option value="autoclave">Autoclave</option>
          <option value="flash_sterilizer">Flash Sterilizer</option>
          <option value="ro">RO System</option>
          <option value="facility_equipment">Facility Equipment</option>
        </select>
      </div>
      <div class="field" style="margin-bottom:12px;"><label>Label (optional)</label><input type="text" id="new-machine-label" value="${isEdit ? UI.escapeHtml(existing.label || '') : ''}"></div>
      <div class="field" style="margin-bottom:12px;"><label>Scheduled operating hours/day</label><input type="number" id="new-machine-hours" value="${isEdit ? existing.scheduled_hours_per_day : 24}" step="0.5"></div>
      <div class="field" id="qa-tests-field">
        <label>Applicable QA tests <span class="hint">(drives what the Sterilizer QA Testing Log offers for this machine)</span></label>
        <div class="radio-row" style="margin-top:6px;">
          <label class="radio-chip${currentTests.includes('Bowie-Dick') ? ' active-good' : ''}" style="cursor:pointer;display:inline-flex;align-items:center;"><input type="checkbox" value="Bowie-Dick" style="margin-right:6px;" ${currentTests.includes('Bowie-Dick') ? 'checked' : ''}>Bowie-Dick</label>
          <label class="radio-chip${currentTests.includes('BI') ? ' active-good' : ''}" style="cursor:pointer;display:inline-flex;align-items:center;"><input type="checkbox" value="BI" style="margin-right:6px;" ${currentTests.includes('BI') ? 'checked' : ''}>BI</label>
          <label class="radio-chip${currentTests.includes('Dummy') ? ' active-good' : ''}" style="cursor:pointer;display:inline-flex;align-items:center;"><input type="checkbox" value="Dummy" style="margin-right:6px;" ${currentTests.includes('Dummy') ? 'checked' : ''}>Dummy/CI</label>
        </div>
        <div class="hint" style="margin-top:6px;">Not every sterilizer is pre-vacuum — uncheck Bowie-Dick for any machine it doesn't apply to.</div>
      </div>
      <div class="modal-actions">
        <button class="btn" id="cancel-add-machine">Cancel</button>
        <button class="btn btn-primary" id="save-add-machine">${isEdit ? 'Save' : 'Add'}</button>
      </div>
    `);
    const typeSelect = modal.querySelector('#new-machine-type');
    typeSelect.value = isEdit ? existing.machine_type : 'autoclave';
    const qaField = modal.querySelector('#qa-tests-field');
    const syncQaVisibility = () => qaField.classList.toggle('hidden', typeSelect.value === 'ro' || typeSelect.value === 'facility_equipment');
    typeSelect.addEventListener('change', syncQaVisibility);
    syncQaVisibility();
    modal.querySelectorAll('#qa-tests-field input[type="checkbox"]').forEach(cb => cb.addEventListener('change', () => {
      cb.closest('.radio-chip').classList.toggle('active-good', cb.checked);
    }));
    modal.querySelector('#cancel-add-machine').addEventListener('click', () => UI.closeModal());
    modal.querySelector('#save-add-machine').addEventListener('click', async () => {
      const machine_id = modal.querySelector('#new-machine-id').value.trim();
      if (!machine_id) { UI.toast('Enter a machine ID', true); return; }
      const machine_type = typeSelect.value;
      const applicable_tests = machine_type === 'ro' ? [] :
        Array.from(modal.querySelectorAll('#qa-tests-field input[type="checkbox"]:checked')).map(cb => cb.value);
      const fields = {
        machine_type,
        label: modal.querySelector('#new-machine-label').value || null,
        scheduled_hours_per_day: parseFloat(modal.querySelector('#new-machine-hours').value) || 24,
        applicable_tests
      };
      const before = isEdit ? { machine_type: existing.machine_type, label: existing.label, scheduled_hours_per_day: existing.scheduled_hours_per_day, applicable_tests: existing.applicable_tests } : null;
      await this._gatedModal(modal, () => this._machineModal(existing), isEdit ? 'Edit Machine' : 'Add Machine',
        { action: isEdit ? 'machine.edit' : 'machine.add', targetType: 'machine', targetId: isEdit ? existing.id : null, targetLabel: machine_id, details: { before, after: fields } },
        () => isEdit ? DB.updateMachine(existing.id, fields) : DB.addMachine({ machine_id, ...fields }),
        () => {
          UI.toast(isEdit ? 'Machine updated' : 'Machine added');
          if (document.getElementById('machine-tbody')) this._loadMachines();
          if (window.onMachineAdded) window.onMachineAdded();
        });
    });
  },

  // ---------------- RO PARAMETERS (need-to-basis activation) ----------------
  async _loadRoParams() {
    const tbody = document.getElementById('ro-param-tbody');
    try {
      const rows = await DB.listRoParameters(false);
      this._roParamsCache = rows;
      tbody.innerHTML = rows.map(p => `
        <tr>
          <td><strong>${UI.escapeHtml(p.name)}</strong></td>
          <td>${UI.escapeHtml(p.unit) || '—'}</td>
          <td>${p.reference_note ? UI.escapeHtml(p.reference_note) : (p.limit_min != null && p.limit_max != null ? `${p.limit_min}–${p.limit_max}` : p.limit_max != null ? `< ${p.limit_max}` : '—')}</td>
          <td>${UI.escapeHtml(p.standard_reference) || '—'}</td>
          <td><span class="badge ${p.active ? 'badge-pass' : 'badge-neutral'}">${p.active ? 'Active' : 'Inactive'}</span></td>
          <td><button class="btn btn-sm" data-toggle-param="${p.id}" data-active="${p.active}">${p.active ? 'Deactivate' : 'Activate'}</button></td>
        </tr>
      `).join('');
      tbody.querySelectorAll('[data-toggle-param]').forEach(b => b.addEventListener('click', async () => {
        const p = (this._roParamsCache || []).find(x => x.id === b.dataset.toggleParam) || {};
        const to = b.dataset.active !== 'true';
        const r = await AuditLog.superuserAction(to ? 'Activate RO Parameter' : 'Deactivate RO Parameter',
          { action: to ? 'ro_param.activate' : 'ro_param.deactivate', targetType: 'ro_parameter', targetId: b.dataset.toggleParam, targetLabel: p.name },
          () => DB.updateRoParameter(b.dataset.toggleParam, { active: to }));
        if (r && r.ok) this._loadRoParams();
      }));
    } catch (e) { tbody.innerHTML = `<tr><td colspan="6" class="empty-state">Couldn't load parameters.</td></tr>`; }
  },
  _roParamModal() {
    const modal = UI.showModal(`
      <h3>Add a parameter</h3>
      <div class="field" style="margin:12px 0;"><label>Name</label><input type="text" id="rp-name"></div>
      <div class="field" style="margin-bottom:12px;"><label>Unit</label><input type="text" id="rp-unit" placeholder="e.g. mg/L"></div>
      <div class="form-grid" style="margin-bottom:12px;">
        <div class="field"><label>Limit min</label><input type="number" step="0.01" id="rp-min"></div>
        <div class="field"><label>Limit max</label><input type="number" step="0.01" id="rp-max"></div>
      </div>
      <div class="field" style="margin-bottom:12px;"><label>Reference note <span class="hint">optional — for compound/conditional limits</span></label><input type="text" id="rp-note"></div>
      <div class="field"><label>Standard reference</label><input type="text" id="rp-std" placeholder="e.g. ANSI/AAMI ST108"></div>
      <div class="modal-actions">
        <button class="btn" id="rp-cancel">Cancel</button>
        <button class="btn btn-primary" id="rp-save">Add</button>
      </div>
    `);
    modal.querySelector('#rp-cancel').addEventListener('click', () => UI.closeModal());
    modal.querySelector('#rp-save').addEventListener('click', async () => {
      const name = modal.querySelector('#rp-name').value.trim();
      if (!name) { UI.toast('Enter a name', true); return; }
      const fields = {
        name, unit: modal.querySelector('#rp-unit').value || null,
        limit_min: modal.querySelector('#rp-min').value ? parseFloat(modal.querySelector('#rp-min').value) : null,
        limit_max: modal.querySelector('#rp-max').value ? parseFloat(modal.querySelector('#rp-max').value) : null,
        reference_note: modal.querySelector('#rp-note').value || null,
        standard_reference: modal.querySelector('#rp-std').value || null,
        active: true, sort_order: (this._roParamsCache || []).length
      };
      await this._gatedModal(modal, () => this._roParamModal(), 'Add RO Parameter',
        { action: 'ro_param.add', targetType: 'ro_parameter', targetLabel: name, details: { limits: { min: fields.limit_min, max: fields.limit_max }, unit: fields.unit } },
        () => DB.addRoParameter(fields),
        () => { UI.toast('Parameter added'); this._loadRoParams(); });
    });
  },

  // ---------------- RO TESTERS (testing device/kit catalog) ----------------
  async _loadRoTesters() {
    const tbody = document.getElementById('ro-tester-tbody');
    try {
      const rows = await DB.listRoTesters(false);
      tbody.innerHTML = rows.length ? rows.map(t => `
        <tr>
          <td><strong>${UI.escapeHtml(t.name)}</strong></td>
          <td>${UI.escapeHtml(t.model) || '—'}</td>
          <td>${UI.escapeHtml(t.make) || '—'}</td>
          <td><span class="badge ${t.active ? 'badge-pass' : 'badge-neutral'}">${t.active ? 'Active' : 'Inactive'}</span></td>
          <td><button class="btn btn-sm" data-toggle-tester="${t.id}" data-active="${t.active}">${t.active ? 'Deactivate' : 'Activate'}</button></td>
        </tr>
      `).join('') : `<tr><td colspan="5" class="empty-state">No testers registered yet.</td></tr>`;
      tbody.querySelectorAll('[data-toggle-tester]').forEach(b => b.addEventListener('click', async () => {
        const to = b.dataset.active !== 'true';
        const t = rows.find(x => x.id === b.dataset.toggleTester) || {};
        const r = await AuditLog.superuserAction(to ? 'Activate RO Tester' : 'Deactivate RO Tester',
          { action: to ? 'ro_tester.activate' : 'ro_tester.deactivate', targetType: 'ro_tester', targetId: b.dataset.toggleTester, targetLabel: t.name },
          () => DB.updateRoTester(b.dataset.toggleTester, { active: to }));
        if (r && r.ok) this._loadRoTesters();
      }));
    } catch (e) { tbody.innerHTML = `<tr><td colspan="5" class="empty-state">Couldn't load testers.</td></tr>`; }
  },
  _roTesterModal() {
    const modal = UI.showModal(`
      <h3>Add a tester</h3>
      <div class="field" style="margin:12px 0;"><label>Name</label><input type="text" id="rt2-name" placeholder="e.g. Hach Conductivity Meter"></div>
      <div class="field" style="margin-bottom:12px;"><label>Model</label><input type="text" id="rt2-model"></div>
      <div class="field"><label>Make/manufacturer</label><input type="text" id="rt2-make"></div>
      <div class="modal-actions">
        <button class="btn" id="rt2-cancel">Cancel</button>
        <button class="btn btn-primary" id="rt2-save">Add</button>
      </div>
    `);
    modal.querySelector('#rt2-cancel').addEventListener('click', () => UI.closeModal());
    modal.querySelector('#rt2-save').addEventListener('click', async () => {
      const name = modal.querySelector('#rt2-name').value.trim();
      if (!name) { UI.toast('Enter a name', true); return; }
      const model = modal.querySelector('#rt2-model').value || null, make = modal.querySelector('#rt2-make').value || null;
      await this._gatedModal(modal, () => this._roTesterModal(), 'Add RO Tester',
        { action: 'ro_tester.add', targetType: 'ro_tester', targetLabel: name, details: { model, make } },
        (who) => DB.addRoTester({ name, model, make, added_by_id: who.id, added_by_name: who.name }),
        () => { UI.toast('Tester added'); this._loadRoTesters(); });
    });
  },

  // ---------------- OFFLINE SYNC STATUS (backlog item #11) ----------------
  _loadSyncIssues() {
    const panel = document.getElementById('sync-issues-panel');
    const pending = OfflineQueue.list();
    const failed = OfflineQueue.listFailed();
    if (pending.length === 0 && failed.length === 0) {
      panel.innerHTML = `<div style="font-size:12.5px;color:var(--ink-soft);">Nothing queued — every log entry has reached the server.</div>`;
      return;
    }
    panel.innerHTML = `
      ${pending.length > 0 ? `<div style="margin-bottom:${failed.length ? '14px' : '0'};font-size:13px;">⏳ ${pending.length} entr${pending.length === 1 ? 'y' : 'ies'} saved offline, waiting to sync — this device just needs to be back online.</div>` : ''}
      ${failed.length > 0 ? `
        <div style="font-size:13px;color:var(--red);font-weight:600;margin-bottom:8px;">⚠ ${failed.length} entr${failed.length === 1 ? 'y' : 'ies'} couldn't be saved to the server (not a connection problem — check with whoever entered these):</div>
        <div style="font-size:12px;font-family:var(--font-mono);background:var(--surface-sunken);border-radius:var(--radius-sm);padding:10px;max-height:160px;overflow:auto;margin-bottom:10px;">
          ${failed.map(f => `${UI.escapeHtml(f.table)} · ${UI.escapeHtml(f._error || 'unknown error')} · ${UI.fmtDateTime(f._failedAt)}`).join('<br>')}
        </div>
        <button class="btn btn-sm" id="clear-failed-writes">Clear this list</button>
      ` : ''}
    `;
    const clearBtn = document.getElementById('clear-failed-writes');
    if (clearBtn) clearBtn.addEventListener('click', () => { OfflineQueue.clearFailed(); this._loadSyncIssues(); });
  },

  // ---------------- TEMPERATURE & HUMIDITY LOCATIONS ----------------
  async _loadThLocations() {
    const tbody = document.getElementById('th-loc-tbody');
    try {
      const rows = await DB.listTempHumidityLocations(false);
      this._thLocationsCache = rows;
      tbody.innerHTML = rows.length ? rows.map(l => `
        <tr>
          <td><strong>${UI.escapeHtml(l.name)}</strong></td>
          <td class="mono">${l.temp_min}–${l.temp_max}</td>
          <td class="mono">${l.humidity_min}–${l.humidity_max}</td>
          <td><span class="badge ${l.active ? 'badge-pass' : 'badge-neutral'}">${l.active ? 'Active' : 'Inactive'}</span></td>
          <td style="display:flex;gap:6px;">
            <button class="btn btn-sm" data-edit-th="${l.id}">Edit</button>
            <button class="btn btn-sm" data-toggle-th="${l.id}" data-active="${l.active}">${l.active ? 'Deactivate' : 'Activate'}</button>
          </td>
        </tr>
      `).join('') : `<tr><td colspan="5" class="empty-state">No locations configured.</td></tr>`;
      tbody.querySelectorAll('[data-toggle-th]').forEach(b => b.addEventListener('click', async () => {
        const to = b.dataset.active !== 'true';
        const l = rows.find(x => x.id === b.dataset.toggleTh) || {};
        const r = await AuditLog.superuserAction(to ? 'Activate Location' : 'Deactivate Location',
          { action: to ? 'th_location.activate' : 'th_location.deactivate', targetType: 'th_location', targetId: b.dataset.toggleTh, targetLabel: l.name },
          () => DB.updateTempHumidityLocation(b.dataset.toggleTh, { active: to }));
        if (r && r.ok) this._loadThLocations();
      }));
      tbody.querySelectorAll('[data-edit-th]').forEach(b => b.addEventListener('click', () => {
        this._thLocationModal(this._thLocationsCache.find(l => l.id === b.dataset.editTh));
      }));
    } catch (e) { tbody.innerHTML = `<tr><td colspan="5" class="empty-state">Couldn't load locations.</td></tr>`; }
  },
  _thLocationModal(existing) {
    const isEdit = !!existing;
    const modal = UI.showModal(`
      <h3>${isEdit ? 'Edit location' : 'Add a location'}</h3>
      <div class="field" style="margin:12px 0;"><label>Name</label><input type="text" id="th-loc-name" value="${isEdit ? UI.escapeHtml(existing.name) : ''}"></div>
      <div class="form-grid" style="margin-bottom:12px;">
        <div class="field"><label>Temp min (°C)</label><input type="number" step="0.1" id="th-loc-tmin" value="${isEdit ? existing.temp_min : 20}"></div>
        <div class="field"><label>Temp max (°C)</label><input type="number" step="0.1" id="th-loc-tmax" value="${isEdit ? existing.temp_max : 24}"></div>
        <div class="field"><label>Humidity min (%)</label><input type="number" step="0.1" id="th-loc-hmin" value="${isEdit ? existing.humidity_min : 20}"></div>
        <div class="field"><label>Humidity max (%)</label><input type="number" step="0.1" id="th-loc-hmax" value="${isEdit ? existing.humidity_max : 60}"></div>
      </div>
      <div class="modal-actions">
        <button class="btn" id="th-loc-cancel">Cancel</button>
        <button class="btn btn-primary" id="th-loc-save">${isEdit ? 'Save' : 'Add'}</button>
      </div>
    `);
    modal.querySelector('#th-loc-cancel').addEventListener('click', () => UI.closeModal());
    modal.querySelector('#th-loc-save').addEventListener('click', async () => {
      const name = modal.querySelector('#th-loc-name').value.trim();
      if (!name) { UI.toast('Enter a name', true); return; }
      const fields = {
        name,
        temp_min: parseFloat(modal.querySelector('#th-loc-tmin').value),
        temp_max: parseFloat(modal.querySelector('#th-loc-tmax').value),
        humidity_min: parseFloat(modal.querySelector('#th-loc-hmin').value),
        humidity_max: parseFloat(modal.querySelector('#th-loc-hmax').value)
      };
      const before = isEdit ? { name: existing.name, temp_min: existing.temp_min, temp_max: existing.temp_max, humidity_min: existing.humidity_min, humidity_max: existing.humidity_max } : null;
      await this._gatedModal(modal, () => this._thLocationModal(existing), isEdit ? 'Edit Location Limits' : 'Add Location',
        { action: isEdit ? 'th_location.edit' : 'th_location.add', targetType: 'th_location', targetId: isEdit ? existing.id : null, targetLabel: name, details: { before, after: fields } },
        () => isEdit ? DB.updateTempHumidityLocation(existing.id, fields) : DB.addTempHumidityLocation({ ...fields, active: true, sort_order: (this._thLocationsCache || []).length }),
        () => { UI.toast(isEdit ? 'Location updated' : 'Location added'); this._loadThLocations(); });
    });
  },

  // ---------------- LOGBOOK SCHEDULES ----------------
  async _loadSchedules() {
    const list = document.getElementById('qa-schedule-list');
    try {
      const machines = await DB.listAllMachines();
      const qaMachines = machines.filter(m => m.machine_type === 'autoclave' || m.machine_type === 'flash_sterilizer');
      list.innerHTML = qaMachines.map(m => `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
          <span>${UI.escapeHtml(m.machine_id)} <span class="hint">${UI.escapeHtml(m.label || '')}</span></span>
          <select data-qa-sched="${m.machine_id}" style="width:150px;">
            <option value="">— not scheduled —</option>
            ${['Monday','Tuesday','Wednesday','Thursday','Friday'].map(d => `<option value="${d}" ${m.qa_schedule_day === d ? 'selected' : ''}>${d}</option>`).join('')}
          </select>
        </div>
      `).join('');
      list.querySelectorAll('[data-qa-sched]').forEach(sel => {
        sel.dataset.prev = sel.value;
        sel.addEventListener('change', async () => {
          const m = machines.find(x => x.machine_id === sel.dataset.qaSched);
          const prev = sel.dataset.prev, next = sel.value;
          await this._gatedChange(sel, () => { sel.value = prev; }, 'Change QA Test Day',
            { action: 'schedule.qa_day', targetType: 'machine', targetId: m.id, targetLabel: m.machine_id, details: { from: prev || null, to: next || null } },
            () => DB.updateMachine(m.id, { qa_schedule_day: next || null }),
            () => { sel.dataset.prev = next; UI.toast(`${sel.dataset.qaSched} schedule saved`); });
        });
      });
    } catch (e) { list.innerHTML = `<div class="empty-state">Couldn't load machines.</div>`; }

    try {
      const params = await DB.listRoParameters(false);
      const roList = document.getElementById('ro-schedule-list');
      roList.innerHTML = params.map(p => `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
          <span>${UI.escapeHtml(p.name)} ${!p.active ? '<span class="hint">(inactive)</span>' : ''}</span>
          <div style="display:flex;gap:6px;">
            <select data-ro-freq="${p.id}" style="width:120px;">
              <option value="daily" ${p.schedule_frequency === 'daily' ? 'selected' : ''}>Daily</option>
              <option value="weekly" ${p.schedule_frequency === 'weekly' ? 'selected' : ''}>Weekly</option>
              <option value="monthly" ${p.schedule_frequency === 'monthly' ? 'selected' : ''}>Monthly</option>
              <option value="quarterly" ${p.schedule_frequency === 'quarterly' ? 'selected' : ''}>Quarterly</option>
            </select>
            <select data-ro-day="${p.id}" style="width:120px;${p.schedule_frequency !== 'weekly' ? 'visibility:hidden;' : ''}">
              <option value="">— day —</option>
              ${['Monday','Tuesday','Wednesday','Thursday','Friday'].map(d => `<option value="${d}" ${p.schedule_day === d ? 'selected' : ''}>${d}</option>`).join('')}
            </select>
          </div>
        </div>
      `).join('');
      roList.querySelectorAll('select').forEach(sel => { sel.dataset.prev = sel.value; });
      const saveRoSchedule = async (paramId) => {
        const freqSel = roList.querySelector(`[data-ro-freq="${paramId}"]`);
        const daySel = roList.querySelector(`[data-ro-day="${paramId}"]`);
        const p = params.find(x => x.id === paramId) || {};
        const prevF = freqSel.dataset.prev, prevD = daySel.dataset.prev;
        const fields = { schedule_frequency: freqSel.value, schedule_day: freqSel.value === 'weekly' ? (daySel.value || null) : null };
        daySel.style.visibility = freqSel.value === 'weekly' ? 'visible' : 'hidden';
        await this._gatedChange(freqSel, () => { freqSel.value = prevF; daySel.value = prevD; daySel.style.visibility = prevF === 'weekly' ? 'visible' : 'hidden'; }, 'Change RO Test Schedule',
          { action: 'schedule.ro_param', targetType: 'ro_parameter', targetId: paramId, targetLabel: p.name, details: { from: { frequency: prevF, day: prevD || null }, to: { frequency: fields.schedule_frequency, day: fields.schedule_day } } },
          () => DB.updateRoParameter(paramId, fields),
          () => { freqSel.dataset.prev = freqSel.value; daySel.dataset.prev = daySel.value; UI.toast('Schedule saved'); });
      };
      roList.querySelectorAll('[data-ro-freq]').forEach(sel => sel.addEventListener('change', () => saveRoSchedule(sel.dataset.roFreq)));
      roList.querySelectorAll('[data-ro-day]').forEach(sel => sel.addEventListener('change', () => saveRoSchedule(sel.dataset.roDay)));
    } catch (e) {
      document.getElementById('ro-schedule-list').innerHTML = `<div class="empty-state">Couldn't load parameters.</div>`;
    }
  },

  // ---------------- DATA RETENTION (backlog item #9) ----------------
  async _loadScheduleOverview() {
    const panel = document.getElementById('schedule-overview-panel');
    try {
      const [machines, roParams] = await Promise.all([DB.listAllMachines(), DB.listRoParameters(false)]);
      const qaMachines = machines.filter(m => m.qa_schedule_day);
      const byFreq = { weekly: [], monthly: [], quarterly: [], daily: [] };
      roParams.forEach(p => {
        const entry = `${p.name}${p.active ? '' : ' <span class="hint">(inactive)</span>'}${p.schedule_day ? ` — ${p.schedule_day}` : ''}`;
        (byFreq[p.schedule_frequency] || byFreq.monthly).push(entry);
      });

      const section = (title, items, note) => `
        <div style="margin-bottom:18px;">
          <div style="font-weight:700;margin-bottom:6px;">${title}</div>
          ${note ? `<div class="hint" style="margin-bottom:6px;">${note}</div>` : ''}
          ${items.length ? `<ul style="margin:0;padding-left:20px;font-size:13px;line-height:1.7;">${items.map(i => `<li>${i}</li>`).join('')}</ul>` : `<div class="hint">None currently.</div>`}
        </div>
      `;

      panel.innerHTML =
        section('Daily (Mon–Fri)', [
          'Temperature &amp; Humidity — Autoclave Area',
          'Temperature &amp; Humidity — Sterile Storage Area',
          ...byFreq.daily
        ]) +
        section('Daily + Sunday', ['CSSD Housekeeping'], 'A Saturday cleaning waives that week\'s Sunday requirement.') +
        section('Weekly', [
          ...qaMachines.map(m => `QA Testing — ${m.machine_id} (${m.qa_schedule_day})`),
          'Cleaning Brush — per brush, per calendar week',
          ...byFreq.weekly
        ]) +
        section('Monthly / Quarterly', [
          ...byFreq.monthly.map(i => `RO — ${i} (monthly)`),
          ...byFreq.quarterly.map(i => `RO — ${i} (quarterly)`)
        ]) +
        section('Event-driven — no calendar schedule', [
          'Equipment Downtime', 'Instrument Maintenance', 'Sterilization Cycle Log', 'Instrument/Supplies Handover'
        ], 'These happen when triggered by a real event, not on a fixed date — nothing to track as "missed".');
    } catch (e) {
      panel.innerHTML = `<div class="empty-state">Couldn't load schedule data.</div>`;
    }
  },

  // ---------------- PAGE NAVIGATION (the settings page is long, so show one group at a time) ----------------
  GROUPS: [
    { id: 'staff', label: 'Staff & access', titles: ['Staff accounts', 'Archived staff', 'Department Accounts'] },
    { id: 'logbooks', label: 'Logbooks & machines', titles: ['Logbook assignments', 'Holiday', 'Machines', 'RO water', 'RO testers', 'Temperature', 'Logbook schedules', 'Schedule Overview'] },
    { id: 'inventory', label: 'Inventory & handover', titles: ['Inventory privileges', 'Handover clean-up'] },
    { id: 'alarms', label: 'Alarms & voice', titles: ['Alarm Sound', 'Alarm Snooze', 'Voice Settings'] },
    { id: 'system', label: 'System & data', titles: ['Offline sync', 'Data retention', 'DTR', 'Version'] },
    { id: 'audit', label: 'Audit & danger zone', titles: ['Audit Log', 'Danger Zone'] }
  ],
  // Sorts every block of the page into its group by the section title it follows, then shows one group.
  _applyTabs(active) {
    const el = document.getElementById('view-admin');
    let cur = null;
    Array.from(el.children).forEach(node => {
      if (node.classList.contains('page-header') || node.id === 'adm-nav') return;
      if (node.classList.contains('section-title')) {
        const t = node.textContent.trim();
        const g = this.GROUPS.find(x => x.titles.some(p => t.startsWith(p)));
        cur = g ? g.id : (cur || 'staff');
      }
      node.dataset.admGroup = cur || 'staff';
    });
    const present = this.GROUPS.filter(g => el.querySelector(`[data-adm-group="${g.id}"]`));
    let sel = active || (function () { try { return sessionStorage.getItem('adm_group'); } catch (_) { return null; } })();
    if (sel !== 'all' && !present.some(g => g.id === sel)) sel = present.length ? present[0].id : 'staff';
    let nav = document.getElementById('adm-nav');
    if (!nav) { nav = document.createElement('div'); nav.id = 'adm-nav'; nav.className = 'radio-row'; nav.style.cssText = 'margin:4px 0 18px;flex-wrap:wrap;'; el.querySelector('.page-header').after(nav); }
    nav.innerHTML = present.map(g => `<button type="button" class="radio-chip ${g.id === sel ? 'active-good' : ''}" data-adm-tab="${g.id}">${g.label}</button>`).join('')
      + `<button type="button" class="radio-chip ${sel === 'all' ? 'active-good' : ''}" data-adm-tab="all">Show everything</button>`;
    nav.querySelectorAll('[data-adm-tab]').forEach(b => b.addEventListener('click', () => this._applyTabs(b.dataset.admTab)));
    el.querySelectorAll('[data-adm-group]').forEach(n => { n.style.display = (sel === 'all' || n.dataset.admGroup === sel) ? '' : 'none'; });
    try { sessionStorage.setItem('adm_group', sel); } catch (_) {}
    this._activeGroup = sel;
  },
  showGroup(id) { this._applyTabs(id); },

  // ---------------- INVENTORY PRIVILEGES ----------------
  async _loadInvPrivileges() {
    const panel = document.getElementById('inv-privs-panel');
    if (!panel) return;
    try {
      const [perms, staff] = await Promise.all([DB.getInventoryPermissions(), DB.listActiveStaff()]);
      let editors = []; try { editors = await DB.listInventoryEditors(); } catch (_) {}
      const A = InventoryView.ACTIONS, keys = Object.keys(A);
      const lvl = k => ['anyone', 'editor', 'superuser'].includes(perms[k]) ? perms[k] : A[k].def;
      const opt = (k, v, t) => `<option value="${v}" ${lvl(k) === v ? 'selected' : ''}>${t}</option>`;
      const people = staff.filter(s => s.role === 'user' || s.role === 'admin');
      panel.innerHTML = `
        <div class="hint" style="margin-bottom:10px;max-width:640px;">Choose who may do each action. <strong>Inventory editors</strong> means superusers, admins and the people ticked below. Superusers can always do everything. A discard is always decided by a <em>different</em> superuser, whatever you pick here. These are PIN checks recorded in the audit log. Rows marked <strong>encoders too</strong> are open to Inventory encoder accounts whatever you pick, except <em>Superusers only</em>, which shuts them out.</div>
        <div id="inv-priv-rows" style="border:1px solid var(--line);border-radius:10px;overflow:hidden;">${keys.map((k, n) => `
          <div style="display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center;justify-content:space-between;padding:10px 14px;${n ? 'border-top:1px solid var(--line);' : ''}">
            <div style="flex:1 1 260px;min-width:0;">${UI.escapeHtml(A[k].label)}${InventoryView.ENCODER_ACTIONS.includes(k) ? ' <span class="badge badge-neutral" title="Inventory encoder accounts can do this unless it is set to Superusers only">encoders too</span>' : ''}</div>
            <select data-priv="${k}" style="flex:0 0 auto;max-width:100%;">${opt(k, 'anyone', 'Any staff member')}${opt(k, 'editor', 'Inventory editors only')}${opt(k, 'superuser', 'Superusers only')}</select>
          </div>`).join('')}</div>
        <div style="margin:10px 0 18px;display:flex;gap:8px;align-items:center;flex-wrap:wrap;"><button class="btn btn-primary btn-sm" id="inv-priv-save">Save privileges</button><button class="btn btn-sm" id="inv-priv-reset">Back to defaults</button></div>
        <div style="font-weight:700;margin-bottom:6px;">Inventory editors</div>
        <div class="hint" style="margin-bottom:8px;">Tick the people who may set up and manage sets and instruments (for example the CSSD Coordinator).</div>
        <div id="inv-editor-list" style="display:flex;flex-wrap:wrap;gap:6px 18px;">
          ${people.length ? people.map(s => `<label style="display:flex;gap:6px;align-items:center;"><input type="checkbox" data-priv-editor="${s.id}" ${editors.includes(s.id) ? 'checked' : ''}> ${UI.escapeHtml(s.name)}${s.job_title ? ` <span class="hint">${UI.escapeHtml(s.job_title)}</span>` : ''}</label>`).join('') : '<span class="hint">No staff yet.</span>'}
        </div>`;
      const save = async (next, label) => {
        const diff = {}; keys.forEach(k => { if (lvl(k) !== next[k]) diff[A[k].label] = `${lvl(k)} → ${next[k]}`; });
        if (!Object.keys(diff).length) { UI.toast('Nothing changed'); return; }
        const r = await AuditLog.superuserAction(label, { action: 'inventory.permissions', targetType: 'app_meta', targetLabel: 'Inventory privileges', details: { changes: diff } },
          () => DB.setInventoryPermissions(next));
        if (r && r.ok) { UI.toast('Inventory privileges saved'); this._loadInvPrivileges(); }
        else if (r && r.error) UI.toast(/inventory_permissions/.test(String(r.error.message || r.error)) ? 'Run sql/migration_inventory_3.sql first' : 'Could not save: ' + (r.error.message || r.error), true);
      };
      panel.querySelector('#inv-priv-save').addEventListener('click', () => {
        const next = {}; panel.querySelectorAll('[data-priv]').forEach(s => { next[s.dataset.priv] = s.value; });
        save(next, 'Save inventory privileges');
      });
      panel.querySelector('#inv-priv-reset').addEventListener('click', () => { const next = {}; keys.forEach(k => { next[k] = A[k].def; }); save(next, 'Reset inventory privileges to defaults'); });
      panel.querySelectorAll('[data-priv-editor]').forEach(cb => cb.addEventListener('change', async () => {
        const person = people.find(p => p.id === cb.dataset.privEditor), on = cb.checked;
        const r = await AuditLog.superuserAction(on ? 'Make inventory editor' : 'Remove inventory editor', {
          action: on ? 'inventory.editor_grant' : 'inventory.editor_revoke', targetType: 'staff', targetId: person.id, targetLabel: person.name
        }, who => DB.setInventoryEditor(person.id, on, who.name));
        if (!r || !r.ok) { cb.checked = !on; return; }
        UI.toast(on ? `${person.name} can now manage the inventory` : `${person.name} is no longer an inventory editor`);
        this._loadStaff();
      }));
    } catch (e) {
      panel.innerHTML = `<div class="empty-state">Couldn't load: ${UI.escapeHtml(e.message || 'offline or unreachable')}</div>`;
    }
  },

  // One button that settles every open handover. Superuser PIN + audit row + required reason.
  async _loadHandoverCleanup() {
    const panel = document.getElementById('handover-cleanup-panel');
    if (!panel) return;
    try {
      const work = await DB.listOpenHandoverWork();
      const nItems = work.items.length, nOld = work.oldProcessing.length + work.oldReleased.length;
      if (!nItems && !nOld) { panel.innerHTML = `<div class="empty-state">Nothing is open. Every handover is already finished.</div>`; return; }
      const batchesTouched = new Set(work.items.map(i => i.handover_id)).size;
      panel.innerHTML = `
        <div style="margin-bottom:10px;"><strong>${nItems + nOld} open</strong> —
          ${nItems} item${nItems === 1 ? '' : 's'} in ${batchesTouched} per-item batch${batchesTouched === 1 ? '' : 'es'},
          ${work.oldProcessing.length} old-style batch${work.oldProcessing.length === 1 ? '' : 'es'} still processing,
          ${work.oldReleased.length} released and waiting for the department to verify.</div>
        <div class="hint" style="margin-bottom:10px;">One click verifies all of them. Per-item lines are marked <strong>Closed out</strong>; old-style batches are marked <strong>Received</strong> with a remark. <strong>No release time is invented</strong>, so turnaround reports stay honest. Your name, the time and the reason are saved in the audit log. Use it for handovers that were already returned. Anything genuinely still in process should be released the normal way instead.</div>
        <div class="field"><label>Reason <span class="hint">required</span></label>
          <input id="ho-cleanup-reason" placeholder="e.g. Already returned before the release buttons worked on PCs"></div>
        <button class="btn btn-danger" id="ho-cleanup-go">Verify all ${nItems + nOld} open handovers</button>`;
      panel.querySelector('#ho-cleanup-go').addEventListener('click', async () => {
        const reason = panel.querySelector('#ho-cleanup-reason').value.trim();
        if (!reason) { UI.toast('Please give a reason', true); return; }
        const labels = work.items.map(i => `${i._batch.serial_number} ${i.item_name}`)
          .concat(work.oldProcessing.concat(work.oldReleased).map(b => `${b.serial_number} (whole batch)`));
        const r = await AuditLog.superuserAction('Verify all open handovers', {
          action: 'handover.bulk_verify', targetType: 'instrument_handovers', targetLabel: `${nItems + nOld} open handovers`,
          reason, details: { items: nItems, batches: nOld, list: labels.slice(0, 60) }
        }, who => DB.bulkVerifyHandovers(work, reason, who));
        if (r && r.ok) {
          UI.toast(`Verified ${nItems + nOld} open handover${nItems + nOld === 1 ? '' : 's'}`);
          this._loadHandoverCleanup();
          if (typeof App !== 'undefined' && App._refreshNavBadges) App._refreshNavBadges();
        }
      });
    } catch (e) {
      panel.innerHTML = `<div class="empty-state">Couldn't load: offline or unreachable.</div>`;
    }
  },

  async _loadDeptAccounts() {
    const panel = document.getElementById('dept-accounts-panel');
    const DEPARTMENTS = ['ER', 'OPD', 'OR', 'WARD 2nd Floor', 'WARD 3rd Floor', 'Other'];
    try {
      const accounts = await DB.listDepartmentAccounts();
      if (accounts.length === 0) {
        panel.innerHTML = `<div class="empty-state">No department accounts registered yet.</div>`;
        return;
      }
      panel.innerHTML = accounts.map(a => `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px;flex-wrap:wrap;">
          <span>${UI.escapeHtml(a.name)}</span>
          <div style="display:flex;gap:6px;">
            <select data-dept-select="${a.id}" style="width:150px;">
              ${DEPARTMENTS.map(d => `<option value="${d}" ${a.department === d ? 'selected' : ''}>${d}</option>`).join('')}
            </select>
            <input type="text" data-dept-other="${a.id}" placeholder="specify" value="${UI.escapeHtml(a.department_other) || ''}" style="width:120px;border:1px solid var(--line);border-radius:var(--radius-sm);padding:6px 8px;${a.department !== 'Other' ? 'visibility:hidden;' : ''}">
          </div>
        </div>
      `).join('');
      panel.querySelectorAll('[data-dept-select]').forEach(sel => {
        const id = sel.dataset.deptSelect;
        const otherInput = panel.querySelector(`[data-dept-other="${id}"]`);
        sel.dataset.prev = sel.value;
        sel.addEventListener('change', async () => {
          const prev = sel.dataset.prev, next = sel.value;
          otherInput.style.visibility = next === 'Other' ? 'visible' : 'hidden';
          await this._gatedChange(sel, () => { sel.value = prev; otherInput.style.visibility = prev === 'Other' ? 'visible' : 'hidden'; }, 'Change Department',
            { action: 'dept_account.department', targetType: 'staff', targetId: id, targetLabel: (accounts.find(x => x.id === id) || {}).name, details: { from: prev, to: next } },
            () => DB.updateStaff(id, { department: next, department_other: next === 'Other' ? otherInput.value || null : null }),
            () => { sel.dataset.prev = next; UI.toast('Department updated'); });
        });
      });
      panel.querySelectorAll('[data-dept-other]').forEach(inp => {
        const id = inp.dataset.deptOther;
        inp.dataset.prev = inp.value;
        inp.addEventListener('change', async () => {
          const prev = inp.dataset.prev, next = inp.value;
          await this._gatedChange(inp, () => { inp.value = prev; }, 'Change Department',
            { action: 'dept_account.department_other', targetType: 'staff', targetId: id, targetLabel: (accounts.find(x => x.id === id) || {}).name, details: { from: prev || null, to: next || null } },
            () => DB.updateStaff(id, { department_other: next || null }),
            () => { inp.dataset.prev = next; UI.toast('Department updated'); });
        });
      });
    } catch (e) {
      panel.innerHTML = `<div class="empty-state">Couldn't load department accounts.</div>`;
    }
  },

  async _loadRetentionPanel() {
    const panel = document.getElementById('retention-panel');
    let meta = null;
    try { meta = await DB.getAppMeta(); } catch (e) {}
    const years = meta ? meta.retention_years : 3;
    panel.innerHTML = `
      <div style="font-size:12.5px;color:var(--ink-soft);margin-bottom:14px;">Log rows older than this are eligible for cleanup. Nothing is ever deleted automatically — cleanup only runs when a superuser triggers it here, and always shows exactly what will be removed first.</div>
      <div class="form-grid" style="margin-bottom:16px;">
        <div class="field"><label>Retention period (years)</label><input type="number" id="retention-years" min="1" step="1" value="${years}"></div>
        <div style="align-self:flex-end;"><button class="btn btn-sm" id="retention-save">Save</button></div>
      </div>
      <button class="btn btn-danger" id="retention-cleanup">Run Cleanup Now</button>
    `;
    panel.querySelector('#retention-save').addEventListener('click', async () => {
      const val = parseInt(panel.querySelector('#retention-years').value, 10);
      if (!val || val < 1) { UI.toast('Enter a valid number of years', true); return; }
      const r = await AuditLog.superuserAction('Change Retention Period', { action: 'settings.retention_years', targetType: 'setting', targetLabel: 'Retention period (years)', details: { from: years, to: val } },
        () => DB.updateAppMeta({ retention_years: val }));
      if (r && r.ok) UI.toast('Retention period saved');
      else panel.querySelector('#retention-years').value = years;   // cancelled or failed: put the old value back
    });
    panel.querySelector('#retention-cleanup').addEventListener('click', () => this._openCleanupModal());
  },

  _openResetModal(tier) {
    const isAll = tier === 'all';
    const phrase = isAll ? 'DELETE ALL' : 'RESET EVERYTHING';
    const modal = UI.showModal(`
      <h3 style="color:var(--red);">⚠ ${isAll ? 'Delete All' : 'Delete Logged Data Only'}</h3>
      <div class="modal-desc">${isAll
        ? 'This permanently deletes <strong>every logged entry</strong> across all 9 logbooks, all pending/schedule exceptions, <strong>and every machine, RO parameter, RO tester, Temp/Humidity location, logbook assignment, and registered brush</strong> — a true factory reset. Only staff accounts are kept, so someone can log in afterward.'
        : 'This permanently deletes <strong>every logged entry</strong> across all 9 logbooks, plus all pending and schedule exceptions, and un-launches the app. Staff, machines, and configuration are kept.'
      } <strong>This cannot be undone.</strong></div>
      <div class="field" style="margin:14px 0 8px;">
        <label>Reason <span class="hint">required, at least 10 characters — saved in the audit log</span></label>
        <textarea id="reset-reason"></textarea>
      </div>
      <div class="field" style="margin:8px 0 14px;">
        <label>Type <span class="mono" style="color:var(--red);">${phrase}</span> to confirm</label>
        <input type="text" id="reset-confirm-input" autocomplete="off">
      </div>
      <div class="modal-actions">
        <button class="btn" id="reset-cancel">Cancel</button>
        <button class="btn btn-danger" id="reset-confirm" disabled>${isAll ? 'Delete all' : 'Reset data'}</button>
      </div>
    `);
    modal.querySelector('#reset-cancel').addEventListener('click', () => UI.closeModal());
    const input = modal.querySelector('#reset-confirm-input');
    const confirmBtn = modal.querySelector('#reset-confirm');
    input.addEventListener('input', () => { confirmBtn.disabled = input.value !== phrase; });
    confirmBtn.addEventListener('click', async () => {
      const reason = modal.querySelector('#reset-reason').value.trim();
      if (reason.length < 10) { UI.toast('Please give a reason (at least 10 characters)', true); return; }
      UI.closeModal();
      const r = await AuditLog.superuserAction(isAll ? 'Delete All Data' : 'Delete Logged Data', {
        action: isAll ? 'data.delete_all' : 'data.reset_logged', targetType: 'data',
        targetLabel: isAll ? 'Everything except staff accounts' : 'All logged entries and exceptions', reason
      }, () => isAll ? DB.deleteAllExceptStaff() : DB.resetDataOnly());
      if (!r || !r.ok) return;
      const total = r.result.reduce((s, x) => s + x.deleted, 0);
      UI.toast(`${isAll ? 'Delete All' : 'Reset'} complete — ${total} row${total === 1 ? '' : 's'} deleted. Reloading…`);
      setTimeout(() => location.reload(), 1200);
    });
  },

  async _openCleanupModal() {
    let meta = null;
    try { meta = await DB.getAppMeta(); } catch (e) {}
    const years = meta ? meta.retention_years : 3;
    const cutoff = new Date();
    cutoff.setFullYear(cutoff.getFullYear() - years);
    const cutoffStr = UI.dateToStr(cutoff);

    const modal = UI.showModal(`
      <h3>Run Cleanup Now</h3>
      <div class="modal-desc">Deletes log rows dated before ${UI.fmtDate(cutoffStr)} (older than ${years} year${years === 1 ? '' : 's'}). This cannot be undone.</div>
      <div id="cleanup-counts" style="margin:14px 0;">Checking…</div>
      <div class="field" style="margin:0 0 14px;"><label>Reason <span class="hint">required, at least 10 characters — saved in the audit log</span></label><textarea id="cleanup-reason" placeholder="e.g. Routine retention cleanup per policy"></textarea></div>
      <div class="modal-actions">
        <button class="btn" id="cleanup-cancel">Cancel</button>
        <button class="btn btn-danger" id="cleanup-confirm" disabled>Delete</button>
      </div>
    `);
    modal.querySelector('#cleanup-cancel').addEventListener('click', () => UI.closeModal());
    const countsEl = modal.querySelector('#cleanup-counts');
    const confirmBtn = modal.querySelector('#cleanup-confirm');
    let counts = [];
    try {
      counts = await DB.countStaleLogs(cutoffStr);
      const total = counts.reduce((sum, c) => sum + c.count, 0);
      if (total === 0) {
        countsEl.innerHTML = `<div class="empty-state">Nothing older than the cutoff — no cleanup needed.</div>`;
        return;
      }
      countsEl.innerHTML = `
        <table style="width:100%;font-size:13px;">
          ${counts.map(c => `<tr><td style="padding:4px 0;">${UI.escapeHtml(c.label)}</td><td class="mono" style="text-align:right;">${c.count}</td></tr>`).join('')}
          <tr style="border-top:1px solid var(--line);font-weight:700;"><td style="padding:6px 0;">Total</td><td class="mono" style="text-align:right;">${total}</td></tr>
        </table>
      `;
      confirmBtn.disabled = false;
      confirmBtn.textContent = `Delete ${total} row${total === 1 ? '' : 's'}`;
    } catch (e) {
      countsEl.innerHTML = `<div class="empty-state">Couldn't check: ${UI.escapeHtml(e.message)}</div>`;
      return;
    }
    confirmBtn.addEventListener('click', async () => {
      const reason = modal.querySelector('#cleanup-reason').value.trim();
      if (reason.length < 10) { UI.toast('Please give a reason (at least 10 characters)', true); return; }
      if (!confirm('This permanently deletes the rows listed above. Continue?')) return;
      const plannedTotal = counts.reduce((sum, c) => sum + c.count, 0);
      UI.closeModal();
      const r = await AuditLog.superuserAction('Delete Old Logs', {
        action: 'data.purge_old_logs', targetType: 'data', targetLabel: `Rows dated before ${cutoffStr}`, reason,
        details: { cutoff: cutoffStr, retention_years: years, rows_expected: plannedTotal, per_table: counts.map(c => ({ table: c.table, count: c.count })) }
      }, () => DB.purgeStaleLogs(cutoffStr));
      if (!r || !r.ok) return;
      const total = r.result.reduce((sum, x) => sum + x.deleted, 0);
      UI.toast(`Deleted ${total} row${total === 1 ? '' : 's'}`);
    });
  },

  // ---------------- AUDIT LOG (read-only) ----------------
  _AUDIT_LABELS: {
    'staff.reset_pin': 'Reset a PIN', 'staff.change_role': 'Changed a role', 'staff.archive': 'Archived staff',
    'staff.restore': 'Restored staff', 'staff.add': 'Created an account', 'staff.edit': 'Edited staff details',
    'exception.add': 'Added a schedule exception', 'exception.remove': 'Removed a schedule exception',
    'inventory.editor_grant': 'Made someone an inventory editor', 'inventory.editor_revoke': 'Removed an inventory editor',
    'handover.item_closeout': 'Closed out old handover items', 'inventory.permissions': 'Changed inventory privileges', 'handover.bulk_verify': 'Verified all open handovers (master button)',
    'inventory.discard_approve': 'Approved an instrument discard', 'inventory.discard_reject': 'Rejected an instrument discard',
    'exception.approve': 'Approved an exception request', 'exception.decline': 'Declined an exception request',
    'data.delete_all': 'Deleted ALL data', 'data.reset_logged': 'Deleted all logged data',
    'data.purge_old_logs': 'Deleted old logs', 'dtr.import': 'Imported DTR attendance',
    'machine.add': 'Added a machine', 'machine.edit': 'Edited a machine', 'machine.activate': 'Activated a machine', 'machine.deactivate': 'Deactivated a machine',
    'ro_param.add': 'Added an RO parameter', 'ro_param.activate': 'Activated an RO parameter', 'ro_param.deactivate': 'Deactivated an RO parameter',
    'ro_tester.add': 'Added an RO tester', 'ro_tester.activate': 'Activated an RO tester', 'ro_tester.deactivate': 'Deactivated an RO tester',
    'th_location.add': 'Added a temp/humidity location', 'th_location.edit': 'Changed temp/humidity limits', 'th_location.activate': 'Activated a location', 'th_location.deactivate': 'Deactivated a location',
    'schedule.qa_day': 'Changed a QA test day', 'schedule.ro_param': 'Changed an RO test schedule',
    'assignments.save': 'Changed logbook assignments', 'dept_account.department': 'Changed a department', 'dept_account.department_other': 'Changed a department name',
    'settings.alarm_snooze': 'Changed alarm snooze time', 'settings.retention_years': 'Changed the retention period', 'settings.version_note': 'Updated the version note',
    'handover.final': 'Made a final handover decision', 'error_report.triage': 'Updated an error report', 'system.launch': 'Launched the app'
  },
  _auditChange(d) {
    if (!d || typeof d !== 'object' || !('from' in d && 'to' in d)) return '';
    const f = v => (v && typeof v === 'object') ? Object.values(v).filter(x => x != null && x !== '').join(' ') : (v == null || v === '' ? '(none)' : v);
    return `<div class="hint" style="margin-top:2px;">${UI.escapeHtml(f(d.from))} → ${UI.escapeHtml(f(d.to))}</div>`;
  },
  async _loadAuditLog() {
    const panel = document.getElementById('audit-log-panel');
    if (!panel) return;
    try {
      const rows = await DB.listAuditLog(100);
      if (rows.length === 0) { panel.innerHTML = `<div class="empty-state">Nothing recorded yet.</div>`; return; }
      // A stacked list rather than a wide table: the action and the person
      // are the point, and a 5-column table pushed them off-screen on phones.
      panel.innerHTML = rows.map((r, i) => {
        const failed = /\.failed$/.test(r.action);
        const base = failed ? r.action.replace(/\.failed$/, '') : r.action;
        const label = this._AUDIT_LABELS[base] || base;
        return `
          <div style="padding:10px 0;${i ? 'border-top:1px solid var(--line);' : ''}">
            <div style="display:flex;justify-content:space-between;gap:4px 12px;flex-wrap:wrap;align-items:baseline;">
              <span><strong>${UI.escapeHtml(r.actor_name)}</strong> — ${UI.escapeHtml(label)}${failed ? ' <span class="badge badge-fail">did not complete</span>' : ''}</span>
              <span class="hint">${UI.fmtDateTime(r.created_at)}</span>
            </div>
            ${r.target_label ? `<div style="font-size:13px;margin-top:2px;">${UI.escapeHtml(r.target_label)}</div>` : ''}
            ${this._auditChange(r.details)}
            ${r.reason ? `<div class="hint" style="margin-top:2px;">Reason: ${UI.escapeHtml(r.reason)}</div>` : ''}
          </div>`;
      }).join('') + `<div class="hint" style="margin-top:8px;">Showing the latest ${rows.length}. Entries cannot be edited or deleted from the app.</div>`;
    } catch (e) {
      panel.innerHTML = `<div class="empty-state">Couldn't load the audit log: ${UI.escapeHtml(e.message)}. If this says the table doesn't exist, run <span class="mono">migration_p1_identity_audit.sql</span> in Supabase.</div>`;
    }
  },

  // ---------------- VERSION & UPDATES ----------------
  async _loadVersionPanel() {
    const panel = document.getElementById('version-panel');
    let meta = null;
    try { meta = await DB.getAppMeta(); } catch (e) {}
    panel.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:16px;margin-bottom:14px;">
        <div>
          <div style="font-size:12px;color:var(--ink-soft);font-weight:600;text-transform:uppercase;letter-spacing:.04em;">Current version</div>
          <div style="font-family:var(--font-mono);font-size:20px;font-weight:600;margin-top:4px;">${meta ? UI.escapeHtml(meta.app_version) : '—'}</div>
          <div style="font-size:12px;color:var(--ink-soft);margin-top:2px;">Released ${meta ? UI.fmtDate(meta.released_on) : '—'}</div>
        </div>
      </div>
      ${meta && meta.changelog ? `<div style="font-size:12.5px;color:var(--ink-soft);margin-bottom:16px;">${UI.escapeHtml(meta.changelog)}</div>` : ''}

      <div style="background:var(--surface-sunken);border-radius:10px;padding:14px 16px;font-size:12.5px;line-height:1.6;">
        <strong>How updates work here</strong><br>
        This app deliberately does <em>not</em> let anyone push new code into it from inside the browser — a client-side "auto-update" button would mean anyone with a superuser PIN could push
        unreviewed code straight into a live hospital system, with no way to review it first and no safe rollback. That's not a risk worth taking for a few-times-a-year update.<br><br>
        Instead, updating the app is a two-minute manual step that never touches your data:
        <ol style="margin:8px 0 8px 18px;padding:0;">
          <li>Get the updated files (Claude can prepare these for you as a download).</li>
          <li>On GitHub.com, open your repo → <strong>Add file → Upload files</strong> → drag in the updated files → Commit.</li>
          <li>GitHub Pages rebuilds automatically within about a minute — no database involved at all.</li>
        </ol>
        Your Supabase database is completely separate from the app's code, so updating the interface never risks or disrupts logged data. The only time the database itself needs a change
        is if a new feature needs a new field or table — in that case you'd run one short SQL script in the Supabase SQL Editor (we'll always give you that exact script, and it only adds
        things, never deletes your existing logs).
      </div>

      <div class="form-actions" style="justify-content:flex-start;margin-top:16px;">
        <button class="btn" id="btn-update-version-note">Update version note (after you deploy new code)</button>
      </div>
    `;
    document.getElementById('btn-update-version-note').addEventListener('click', () => this._editVersionModal(meta));
  },

  _editVersionModal(meta) {
    const modal = UI.showModal(`
      <h3>Update version note</h3>
      <div class="modal-desc">This just updates the label shown here — run this after you've actually deployed new files to GitHub.</div>
      <div class="field" style="margin-bottom:12px;"><label>Version</label><input type="text" id="ver-num" value="${meta ? UI.escapeHtml(meta.app_version) : ''}"></div>
      <div class="field"><label>What changed</label><textarea id="ver-changelog">${meta ? UI.escapeHtml(meta.changelog || '') : ''}</textarea></div>
      <div class="modal-actions">
        <button class="btn" id="ver-cancel">Cancel</button>
        <button class="btn btn-primary" id="ver-save">Save</button>
      </div>
    `);
    modal.querySelector('#ver-cancel').addEventListener('click', () => UI.closeModal());
    modal.querySelector('#ver-save').addEventListener('click', async () => {
      const fields = {
        app_version: modal.querySelector('#ver-num').value.trim(),
        changelog: modal.querySelector('#ver-changelog').value.trim(),
        released_on: UI.todayStr()
      };
      await this._gatedModal(modal, () => this._editVersionModal(meta), 'Update Version Note',
        { action: 'settings.version_note', targetType: 'setting', targetLabel: 'App version', details: { from: meta ? meta.app_version : null, to: fields.app_version } },
        () => DB.updateAppMeta(fields),
        () => { UI.toast('Version note updated'); this._loadVersionPanel(); });
    });
  }
};
