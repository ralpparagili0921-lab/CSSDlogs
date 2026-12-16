// ============================================================
// IDENTITY CONFIRM — shared across every logbook's recording points.
// CSSD staff tend to leave the app logged in on a shared device, and
// whoever's physically there just logs the next entry without
// re-authenticating — so the staff_id/staff_name a record ends up
// with is only as reliable as who happened to be logged in, not who
// actually did the thing. This asks "who are you, right now" at the
// moment of the action itself — name-select, then that person's own
// PIN — and returns THAT confirmed identity, deliberately independent
// of whatever Auth.currentStaff currently says. Used everywhere a
// recordable action happens, not just the primary log-entry saves —
// captured broadly and consistently so it's usable for KPI analysis
// later, per the user's explicit call.
//
// Usage, right before the actual DB write, replacing a direct
// Auth.currentStaff.id/.name:
//   const who = await IdentityConfirm.confirm('Save Reading');
//   if (!who) return; // cancelled
//   ... staff_id: who.id, staff_name: who.name ...
// ============================================================

const IdentityConfirm = {
  // actionLabel appears in the modal ("Confirm your identity to
  // Save Reading"). Resolves to {id, name} once a real PIN match
  // succeeds, or null if the person cancels — always check for null
  // before proceeding with the write it's guarding.
  //
  // opts.requireRole (optional, e.g. 'superuser'): only active staff with
  // that exact role are offered, so a regular user can never sign off an
  // admin-level action even on a shared, already-logged-in device. The
  // resolved object then also carries the confirmed person's role.
  async confirm(actionLabel, opts) {
    opts = opts || {};
    let staff;
    try { staff = await DB.listActiveStaffAll(); } catch (e) {
      UI.toast('Could not load staff — offline or unreachable', true);
      return null;
    }
    // Inventory encoders only ever confirm Instrument Inventory actions; they are never offered anywhere else.
    if (!opts.includeEncoders) staff = staff.filter(s => s.role !== 'inventory_encoder');
    if (opts.requireRole) {
      staff = staff.filter(s => s.role === opts.requireRole);
      if (staff.length === 0) {
        UI.toast(`No active ${opts.requireRole} account is available to confirm this`, true);
        return null;
      }
    }
    // opts.filter (optional): (staff) => boolean, for rules that are not a single
    // role (e.g. "superuser, admin or inventory editor", or "not the person who
    // asked"). opts.hint is the sentence shown above the names when it is used.
    if (opts.filter) {
      staff = staff.filter(opts.filter);
      if (staff.length === 0) {
        UI.toast(opts.emptyMessage || 'No account is available to confirm this', true);
        return null;
      }
    }
    return new Promise((resolve) => {
      const modal = UI.showModal(`
        <div class="pin-label" style="margin-bottom:8px;">Confirm your identity to ${UI.escapeHtml(actionLabel)}</div>
        ${opts.requireRole ? `<div class="default-pin-hint" style="margin-bottom:10px;">This action needs a <strong>${UI.escapeHtml(opts.requireRole)}</strong> PIN. It will be recorded under the name you pick.</div>` : ''}
        ${opts.hint ? `<div class="default-pin-hint" style="margin-bottom:10px;">${UI.escapeHtml(opts.hint)}</div>` : ''}
        <div class="staff-grid" id="ic-name-grid">
          ${staff.map(s => `<button class="staff-btn" data-id="${s.id}">${UI.escapeHtml(s.name)}</button>`).join('')}
        </div>
        <div style="text-align:center;margin-top:12px;"><button class="btn btn-sm" id="ic-cancel">Cancel</button></div>
      `);
      let settled = false;
      const finish = (result) => { if (!settled) { settled = true; resolve(result); } };
      modal.querySelector('#ic-cancel').addEventListener('click', () => { UI.closeModal(); finish(null); });
      modal.querySelectorAll('[data-id]').forEach(btn => btn.addEventListener('click', () => {
        const s = staff.find(x => x.id === btn.dataset.id);
        UI.closeModal();
        this._renderPinPad(s, actionLabel, (confirmed) => finish(confirmed));
      }));
    });
  },

  _renderPinPad(s, actionLabel, onDone) {
    const modal = UI.showModal(`
      <div class="pin-label" style="margin-bottom:10px;">Enter PIN for ${UI.escapeHtml(s.name)}</div>
      <div class="pin-dots" id="ic-pin-dots"><div class="pin-dot"></div><div class="pin-dot"></div><div class="pin-dot"></div><div class="pin-dot"></div></div>
      <div class="pin-pad" id="ic-pin-pad">
        ${[1,2,3,4,5,6,7,8,9].map(n => `<button class="pin-key" data-key="${n}">${n}</button>`).join('')}
        <button class="pin-key func" data-key="back">←</button>
        <button class="pin-key" data-key="0">0</button>
        <button class="pin-key func" data-key="clear">C</button>
      </div>
      <div id="ic-pin-error" class="hint" style="color:var(--red);min-height:16px;margin-top:8px;text-align:center;"></div>
      <div style="text-align:center;margin-top:8px;"><button class="btn btn-sm" id="ic-pin-cancel">Cancel</button></div>
    `);
    let buf = '';
    let settled = false;
    const finish = (result) => { if (!settled) { settled = true; onDone(result); } };
    modal.querySelector('#ic-pin-cancel').addEventListener('click', () => { UI.closeModal(); finish(null); });
    const dots = () => modal.querySelectorAll('#ic-pin-dots .pin-dot').forEach((d, i) => d.classList.toggle('filled', i < buf.length));
    let checking = false;
    modal.querySelectorAll('#ic-pin-pad .pin-key').forEach(k => k.addEventListener('click', async () => {
      if (checking) return;
      const key = k.dataset.key;
      if (key === 'clear') { buf = ''; dots(); return; }
      if (key === 'back') { buf = buf.slice(0, -1); dots(); return; }
      if (buf.length >= 4) return;
      buf += key;
      dots();
      if (buf.length === 4) {
        const entered = buf;
        buf = '';
        const errEl = modal.querySelector('#ic-pin-error');
        checking = true;
        errEl.textContent = 'Checking…';
        let status;
        try { status = await DB.verifyPin(s.id, entered); }
        catch (e) { status = 'error'; errEl.textContent = 'Could not check the PIN: ' + e.message; }
        checking = false;
        if (status === 'ok') {
          UI.closeModal();
          const who = { id: s.id, name: s.name, role: s.role };
          // Kept so a server-side action (reset PIN, create account) can re-prove
          // this PIN. Non-enumerable: never copied into logs, JSON or audit details.
          Object.defineProperty(who, '_pin', { value: entered, enumerable: false });
          finish(who);
        } else {
          dots();
          if (status !== 'error') errEl.textContent = DB.pinProblemText(status);
        }
      }
    }));
  }
};
