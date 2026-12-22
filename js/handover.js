// ============================================================
// INSTRUMENT HANDOVER — 7th logbook, CSSD staff side. Submission
// (intake) now happens exclusively through the public, no-login
// portal on the login screen (js/handover-submit-portal.js) — that's
// how ER/OPD/OR/Ward staff submit items. CSSD staff, once logged in,
// only ever see the release side here: what's waiting, and marking
// it Released once sterilized and packed. Both submission and
// release are timestamped automatically, at each respective step.
// ============================================================

const HandoverView = {
  async render() {
    const el = document.getElementById('view-handover');
    el.innerHTML = `
      <div class="page-header">
        <div>
          <div class="eyebrow">Logbook</div>
          <h1>Instrument/Supplies Handover</h1>
          <div class="desc">Departments submit items through the login-screen portal. Your job here is releasing once sterilized and packed.</div>
        </div>
      </div>

      <div id="ho-items-panel">
        <div class="section-title" style="margin-top:0;">Items — mark ready for release <span class="count" id="ho-items-ready-count">—</span> <span class="hint" style="font-weight:400;">once marked, its two release PINs appear on the department's portal</span></div>
        <div id="ho-items-ready-list"></div>

        <div class="section-title">Recently Released Items <span class="hint" style="font-weight:400;">across every department</span></div>
        <div id="ho-items-recent-release-list"></div>

        <div id="ho-closeout" class="hidden" style="margin:18px 0;"></div>
      </div>

      <div id="ho-wide-dashboard">
        <div style="display:flex;gap:10px;align-items:center;margin-bottom:14px;flex-wrap:wrap;">
          <input type="text" id="ho-wide-search" placeholder="Search reference #, department, item..." style="flex:1;min-width:220px;">
          <select id="ho-wide-status-filter">
            <option value="">All statuses</option>
            <option value="Awaiting Intake">Awaiting Intake</option>
            <option value="Intake Discrepancy">Intake Discrepancy</option>
            <option value="Processing">Processing</option>
            <option value="Late">Late</option>
            <option value="Released">Released</option>
            <option value="Pending Balance">Pending Balance</option>
            <option value="Received">Received</option>
          </select>
        </div>
        <div class="table-wrap"><table>
          <thead><tr><th>Ref #</th><th>Department</th><th>Submitted by</th><th>Received</th><th>Status</th></tr></thead>
          <tbody id="ho-wide-tbody"><tr><td colspan="5" class="empty-state">Loading…</td></tr></tbody>
        </table></div>
        <div id="ho-wide-pagination" style="margin-top:12px;"></div>
      </div>

      <div id="ho-narrow-sections">
      <div class="section-title">Awaiting Intake Verification <span class="count" id="ho-intake-count">—</span> <span class="hint" style="font-weight:400;">confirm what was actually received before processing begins</span></div>
      <div id="ho-intake-list"></div>

      <div class="section-title">Unprocessed Discrepancy <span class="count" id="ho-intake-disc-count">—</span> <span class="hint" style="font-weight:400;">received fewer than the department submitted</span></div>
      <div id="ho-intake-disc-list"></div>

      <div class="section-title">Processing — awaiting release <span class="count" id="ho-open-count">—</span></div>
      <div id="ho-open-list"></div>

      <div class="section-title">Released — awaiting department verification <span class="count" id="ho-released-count">—</span></div>
      <div id="ho-released-list"></div>

      <div class="section-title">Pending Balance <span class="count" id="ho-balance-count">—</span></div>
      <div id="ho-balance-list"></div>

      <div class="section-title">Unresolved Items <span class="count" id="ho-unresolved-count">—</span> <span class="hint" style="font-weight:400;">superuser makes the final call here</span></div>
      <div id="ho-unresolved-list"></div>

      <div class="section-title" style="display:flex;align-items:center;justify-content:space-between;">
        <span>Late Release <span class="count" id="ho-late-count">—</span> <span class="hint" style="font-weight:400;">turnaround target: 3 days from submission</span></span>
      </div>
      ${SearchBar.render('ho-late-search')}
      <div class="table-wrap"><table>
        <thead><tr><th>Ref #</th><th>Department</th><th>Submitted</th><th>Released</th><th></th><th></th></tr></thead>
        <tbody id="ho-late-tbody"><tr><td colspan="6" class="empty-state">Loading…</td></tr></tbody>
      </table></div>

      <div class="section-title" style="display:flex;align-items:center;justify-content:space-between;">
        <span>Recent handovers <span class="count" id="ho-count">—</span></span>
        <button class="btn btn-sm" id="ho-view-history">View all history →</button>
      </div>
      ${SearchBar.render('ho-search')}
      <div class="table-wrap"><table>
        <thead><tr><th>Ref #</th><th>Department</th><th>Submitted by</th><th>Status</th><th>Received</th><th></th><th></th></tr></thead>
        <tbody id="ho-tbody"><tr><td colspan="7" class="empty-state">Loading…</td></tr></tbody>
      </table></div>
      </div>
    `;
    document.getElementById('ho-view-history').addEventListener('click', () => App.navigate('handover-history'));
    document.getElementById('ho-wide-search').addEventListener('input', () => this._renderWideDashboard());
    document.getElementById('ho-wide-status-filter').addEventListener('change', () => this._renderWideDashboard());
    this._loadIntake();
    this._loadIntakeDiscrepancies();
    this._loadOpen();
    this._loadItemsAwaitingReady();
    this._loadRecentlyReleasedItems();
    this._loadCloseout();
    this._loadReleased();
    this._loadBalance();
    this._loadLate();
    this._loadTable();
    this._loadWideDashboard();
  },

  _renderItemsList(items) {
    if (!items || items.length === 0) return '(no items listed)';
    return items.map(it => `${UI.escapeHtml(it.name)} <span class="hint">× ${it.qty}</span>`).join('<br>');
  },

  _renderHandoverDetails(r) {
    const row = (label, value) => value ? `<div style="margin-bottom:4px;"><span class="hint">${label}:</span> ${value}</div>` : '';
    const items = r.load_contents || [];
    return `
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:12px;">
        <div>
          <div style="font-weight:700;margin-bottom:6px;">Timeline</div>
          ${row('Submitted', UI.fmtDateTime(r.received_at))}
          ${row('Released', r.released_at ? `${UI.fmtDateTime(r.released_at)} by ${UI.escapeHtml(r.released_by_name)}` : null)}
          ${row('Verified', r.received_verified_at ? `${UI.fmtDateTime(r.received_verified_at)} by ${UI.escapeHtml(r.received_verified_by_name)}` : null)}
        </div>
        <div>
          <div style="font-weight:700;margin-bottom:6px;">Submission</div>
          ${row('Department', UI.escapeHtml(this._deptLabel(r)))}
          ${row('Submitted by', UI.escapeHtml(r.submitted_by_name))}
          ${row('Remarks', UI.escapeHtml(r.remarks))}
        </div>
      </div>
      <div style="font-weight:700;margin-bottom:6px;">Items</div>
      ${items.map(it => `
        <div style="margin-bottom:8px;padding-bottom:8px;border-bottom:1px dashed var(--line);">
          <strong>${UI.escapeHtml(it.name)}</strong> — submitted ${it.qty}${it.received_qty != null ? `, received ${it.received_qty}` : ''}
          ${it.verify_remarks ? row('Verify remarks', UI.escapeHtml(it.verify_remarks)) : ''}
          ${it.cssd_action ? row('CSSD action', `${it.cssd_action} by ${UI.escapeHtml(it.cssd_action_by)} at ${UI.fmtDateTime(it.cssd_action_at)}${it.cssd_remarks ? ' — ' + UI.escapeHtml(it.cssd_remarks) : ''}`) : ''}
          ${it.final_status ? row('Final', `${it.final_status} by ${UI.escapeHtml(it.final_by)} at ${UI.fmtDateTime(it.final_at)}${it.final_remarks ? ' — ' + UI.escapeHtml(it.final_remarks) : ''}`) : ''}
        </div>
      `).join('') || '(no items listed)'}
    `;
  },

  async _loadBalance() {
    const bWrap = document.getElementById('ho-balance-list');
    const uWrap = document.getElementById('ho-unresolved-list');
    try {
      const rows = await DB.listPendingBalanceAll();
      // Split per-item, not per-handover — one handover can have some
      // items already resolved and others still awaiting review.
      const awaitingReview = [];    // shortfall, no cssd_action yet
      const awaitingDeptReverify = []; // CSSD released the remainder, department hasn't confirmed receipt yet
      const unresolved = [];        // cssd_action === 'unresolved', no final_status yet
      rows.forEach(r => {
        (r.load_contents || []).forEach(it => {
          if ((it.received_qty ?? it.qty) >= it.qty) return; // not actually short
          if (it.final_status) return; // already finalized, done
          if (it.awaiting_reverification) awaitingDeptReverify.push({ handover: r, item: it });
          else if (!it.cssd_action) awaitingReview.push({ handover: r, item: it });
          else if (it.cssd_action === 'unresolved') unresolved.push({ handover: r, item: it });
        });
      });

      document.getElementById('ho-balance-count').textContent = awaitingReview.length + awaitingDeptReverify.length;
      const reviewHtml = awaitingReview.length === 0 ? '' : awaitingReview.map(({ handover, item }) => `
          <div class="card card-pad pending-highlight" style="margin-bottom:10px;display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;">
            <div>
              <strong>${UI.escapeHtml(this._deptLabel(handover))}</strong> · ${UI.escapeHtml(handover.serial_number)}
              <div class="hint" style="margin-top:4px;">${UI.escapeHtml(item.name)} — received ${item.received_qty} of ${item.qty}${item.verify_remarks ? ` · "${UI.escapeHtml(item.verify_remarks)}"` : ''}</div>
            </div>
            <div style="display:flex;gap:8px;">
              <button class="btn btn-sm btn-primary" data-resolve-item="${handover.id}|${item.id}">Resolve — release remaining balance</button>
              <button class="btn btn-sm" data-unresolve-item="${handover.id}|${item.id}">Unresolved</button>
            </div>
          </div>
        `).join('');
      const reverifyHtml = awaitingDeptReverify.length === 0 ? '' : awaitingDeptReverify.map(({ handover, item }) => `
          <div class="card card-pad" style="margin-bottom:10px;background:rgba(27,110,120,0.06);border-color:rgba(27,110,120,0.3);">
            <strong>${UI.escapeHtml(this._deptLabel(handover))}</strong> · ${UI.escapeHtml(handover.serial_number)}
            <div class="hint" style="margin-top:4px;">${UI.escapeHtml(item.name)} — released remaining ${item.reverify_qty}, waiting on ${UI.escapeHtml(this._deptLabel(handover))} to confirm receipt via their Releasing of Items window.</div>
          </div>
        `).join('');
      bWrap.innerHTML = (reviewHtml + reverifyHtml) || `<div class="card card-pad empty-state" style="padding:14px;">Nothing awaiting review.</div>`;
      bWrap.querySelectorAll('[data-resolve-item]').forEach(btn => btn.addEventListener('click', () => this._resolveItem(...btn.dataset.resolveItem.split('|'), 'resolved')));
      bWrap.querySelectorAll('[data-unresolve-item]').forEach(btn => btn.addEventListener('click', () => this._openUnresolvedModal(...btn.dataset.unresolveItem.split('|'))));

      document.getElementById('ho-unresolved-count').textContent = unresolved.length;
      const isSuperuser = Auth.currentStaff.role === 'superuser';
      uWrap.innerHTML = unresolved.length === 0
        ? `<div class="card card-pad empty-state" style="padding:14px;">No unresolved items.</div>`
        : unresolved.map(({ handover, item }) => `
          <div class="card card-pad" style="margin-bottom:10px;background:rgba(196,67,46,0.06);border-color:rgba(196,67,46,0.3);">
            <strong>${UI.escapeHtml(this._deptLabel(handover))}</strong> · ${UI.escapeHtml(handover.serial_number)}
            <div class="hint" style="margin-top:4px;">${UI.escapeHtml(item.name)} — received ${item.received_qty} of ${item.qty}</div>
            <div class="hint">CSSD remarks: ${UI.escapeHtml(item.cssd_remarks) || '—'} · by ${UI.escapeHtml(item.cssd_action_by)}</div>
            ${isSuperuser ? `
              <div style="display:flex;gap:8px;margin-top:10px;">
                <button class="btn btn-sm btn-primary" data-final="${handover.id}|${item.id}|final_resolved">Final Resolved</button>
                <button class="btn btn-sm" data-final="${handover.id}|${item.id}|final_unresolved">Final Unresolved</button>
              </div>
            ` : `<div class="hint" style="margin-top:6px;">Only a superuser can make this final.</div>`}
          </div>
        `).join('');
      uWrap.querySelectorAll('[data-final]').forEach(btn => {
        const [handoverId, itemId, status] = btn.dataset.final.split('|');
        btn.addEventListener('click', () => this._openFinalModal(handoverId, itemId, status));
      });
    } catch (e) {
      bWrap.innerHTML = `<div class="card card-pad empty-state">Couldn't load.</div>`;
      uWrap.innerHTML = '';
    }
  },

  // Returns false if the person backed out at the PIN prompt.
  async _resolveItem(handoverId, itemId, action, remarks) {
    // The action is stamped with whoever confirms their PIN here, not
    // whoever happens to be logged in on the shared device.
    const who = await IdentityConfirm.confirm(action === 'resolved' ? 'Release Remaining Balance' : 'Mark Item Unresolved');
    if (!who) return false;
    try {
      const rows = await DB.listPendingBalanceAll();
      const handover = rows.find(r => r.id === handoverId);
      if (!handover) return;
      const updatedItems = (handover.load_contents || []).map(it => {
        if (it.id !== itemId) return it;
        const base = { ...it, cssd_action: action, cssd_remarks: remarks || null, cssd_action_at: TrueTime.nowISO(), cssd_action_by: who.name, cssd_action_by_id: who.id };
        // "Resolved" releases the remaining balance for the department to
        // verify again — it doesn't close the item out immediately. Only
        // the department confirming receipt (or a superuser's final call)
        // actually ends it.
        if (action === 'resolved') {
          base.awaiting_reverification = true;
          base.reverify_qty = it.qty - (it.received_qty ?? 0);
        }
        return base;
      });
      const stillOpen = updatedItems.some(it => (it.received_qty ?? it.qty) < it.qty && !it.final_status);
      const result = await DB.updateHandoverItems(handoverId, updatedItems, stillOpen);
      UI.writeResultToast(result, action === 'resolved' ? 'Remaining balance released — awaiting department re-verification' : 'Marked unresolved');
      this._loadBalance();
      return true;
    } catch (e) { UI.toast('Could not save: ' + e.message, true); return true; }
  },

  _openUnresolvedModal(handoverId, itemId, preRemarks) {
    const modal = UI.showModal(`
      <h3>Mark Unresolved</h3>
      <div class="modal-desc">This needs a reason — it'll wait for a superuser's final decision.</div>
      <div class="field" style="margin:14px 0;"><label>Remarks</label><textarea id="ho-unresolve-remarks" required>${UI.escapeHtml(preRemarks || '')}</textarea></div>
      <div class="modal-actions">
        <button class="btn" id="ho-unresolve-cancel">Cancel</button>
        <button class="btn btn-primary" id="ho-unresolve-submit">Submit</button>
      </div>
    `);
    modal.querySelector('#ho-unresolve-cancel').addEventListener('click', () => UI.closeModal());
    modal.querySelector('#ho-unresolve-submit').addEventListener('click', async () => {
      const remarks = document.getElementById('ho-unresolve-remarks').value.trim();
      if (!remarks) { UI.toast('Remarks are required to mark something unresolved', true); return; }
      UI.closeModal();
      const done = await this._resolveItem(handoverId, itemId, 'unresolved', remarks);
      if (done === false) this._openUnresolvedModal(handoverId, itemId, remarks);   // backed out of the PIN: keep what was typed
    });
  },

  _openFinalModal(handoverId, itemId, status, preRemarks) {
    const label = status === 'final_resolved' ? 'Final Resolved' : 'Final Unresolved';
    const modal = UI.showModal(`
      <h3>${label}</h3>
      <div class="modal-desc">This is the last word on this item — it closes out of Pending Balance either way. A superuser PIN is needed, and the decision is recorded in the Audit Log.</div>
      <div class="field" style="margin:14px 0;"><label>Remarks <span class="hint">optional</span></label><textarea id="ho-final-remarks">${UI.escapeHtml(preRemarks || '')}</textarea></div>
      <div class="modal-actions">
        <button class="btn" id="ho-final-cancel">Cancel</button>
        <button class="btn btn-primary" id="ho-final-submit">Confirm ${label}</button>
      </div>
    `);
    modal.querySelector('#ho-final-cancel').addEventListener('click', () => UI.closeModal());
    modal.querySelector('#ho-final-submit').addEventListener('click', async () => {
      const remarks = document.getElementById('ho-final-remarks').value || null;
      UI.closeModal();
      const r = await AuditLog.superuserAction('Final Decision on Handover Item', {
        action: 'handover.final', targetType: 'handover_item', targetId: itemId,
        details: { handover_id: handoverId, decision: status, remarks }
      }, async (who) => {
        const rows = await DB.listPendingBalanceAll();
        const handover = rows.find(x => x.id === handoverId);
        if (!handover) throw new Error('That handover is no longer in the pending list');
        const updatedItems = (handover.load_contents || []).map(it => it.id === itemId
          ? { ...it, final_status: status, final_remarks: remarks, final_at: TrueTime.nowISO(), final_by: who.name, final_by_id: who.id }
          : it);
        const stillOpen = updatedItems.some(it => (it.received_qty ?? it.qty) < it.qty && !it.final_status);
        return DB.updateHandoverItems(handoverId, updatedItems, stillOpen);
      });
      if (!r) { this._openFinalModal(handoverId, itemId, status, remarks); return; }   // backed out of the PIN
      if (r.ok) { UI.writeResultToast(r.result, `Marked ${label}`); this._loadBalance(); }
    });
  },

  _deptLabel(r) {
    return r.department === 'Other' ? (r.department_other || 'Other') : r.department;
  },

  // A handover is "late" if it's still awaiting release past the 3-day
  // window (Processing), OR it WAS released, but took longer than 3
  // days to get there — both count, since the point is measuring
  // whether CSSD met its own turnaround commitment, not just whether
  // something is currently overdue. received_at is submission despite
  // the column name (see schema comment) — released_at is when CSSD
  // actually marked it Released. Shared with DepartmentPortal.
  //
  // A batch from the per-item flow stays 'Processing' for good (nothing flips
  // it), so for those the answer comes from its items instead (r._items, see
  // DB._attachItemSummary): each item has its own clock, started when both
  // submission PINs were in, and stopped when CSSD's release PIN went in.
  _itemSubmittedAt(it) {
    return Math.max(new Date(it.dept_submit_confirmed_at || 0).getTime(), new Date(it.cssd_submit_confirmed_at || 0).getTime());
  },
  isPerItem(r) { return !!(r && r._items && r._items.length); },
  // Per-item batch: how many of its items are fully released (both release PINs).
  // An item is finished when CSSD's release PIN is in, or a superuser closed it out.
  itemDone(it) { return !!(it.cssd_release_confirmed_at || it.closed_out_at); },
  itemProgress(r) {
    const items = r._items || [];
    return { total: items.length, released: items.filter(it => it.cssd_release_confirmed_at).length,
             closed: items.filter(it => !it.cssd_release_confirmed_at && it.closed_out_at).length,
             done: items.filter(it => this.itemDone(it)).length };
  },
  // True while there is still something for someone to do on this batch.
  isOpenBatch(r) {
    if (r.status !== 'Processing') return false;
    if (this.isPerItem(r)) return r._items.some(it => !this.itemDone(it));
    return true;
  },
  // When the batch was finished: the last item's release for a per-item batch.
  batchReleasedAt(r) {
    if (this.isPerItem(r)) {
      if (this.isOpenBatch(r)) return null;
      return r._items.reduce((m, it) => (it.cssd_release_confirmed_at && (!m || it.cssd_release_confirmed_at > m)) ? it.cssd_release_confirmed_at : m, null);
    }
    return r.released_at || null;
  },
  isLateRelease(r) {
    if (!r.received_at) return false;
    if (this.isPerItem(r)) {
      const now = TrueTime.now().getTime();
      return r._items.some(it => {
        if (it.closed_out_at && !it.cssd_release_confirmed_at) return false;   // closed out: no release time to judge
        const sub = this._itemSubmittedAt(it);
        if (!sub) return false;
        const deadline = sub + 3 * 86400000;
        return it.cssd_release_confirmed_at ? new Date(it.cssd_release_confirmed_at).getTime() > deadline : now > deadline;
      });
    }
    const deadline = new Date(r.received_at).getTime() + 3 * 86400000;
    if (r.status === 'Processing') return TrueTime.now().getTime() > deadline;
    return !!r.released_at && new Date(r.released_at).getTime() > deadline;
  },
  // Late AND still unfinished: the only case that should glow red like an alarm.
  // A handover that was released late stays labelled "Late" (that is history),
  // but it is no longer something anyone can act on.
  isOverdueNow(r) {
    return this.isLateRelease(r) && this.isOpenBatch(r);
  },

  // A single handover can genuinely carry several independent things
  // at once — still Processing AND late AND has an intake
  // discrepancy, say. Returns every badge that currently applies,
  // each optionally carrying an actionKey the consolidated wide-screen
  // view's Quick Edit panel uses to know which form to show. Shared
  // with DepartmentPortal, whose own action set differs (no intake
  // step, has "Verify Remaining" instead).
  computeStatusBadges(r) {
    const badges = [];
    if (r.status === 'Received') {
      badges.push({ label: 'Received', tone: 'success' });
      // Set together with status: 'Received' in the same DB write
      // (see DepartmentPortal._openVerifyModal) — this can never
      // genuinely apply while status is still 'Released', despite
      // that being the more obvious place to check it.
      if (r.has_pending_balance) badges.push({ label: 'Pending Balance', tone: 'danger', actionKey: 'balance' });
    } else if (r.status === 'Released') {
      badges.push({ label: 'Released', tone: 'accent' });
    } else { // Processing
      if (this.isPerItem(r)) {
        const pr = this.itemProgress(r);
        if (pr.done === pr.total) badges.push({ label: pr.closed ? 'Closed out' : 'Released', tone: pr.closed ? 'neutral' : 'accent' });
        else badges.push({ label: `Per-Item Tracking · ${pr.done}/${pr.total} done`, tone: 'neutral' });
      } else if (this._itemHandoverIds && this._itemHandoverIds.has(r.id)) {
        // A batch from the new per-item flow — intake_verified_at is
        // never set by that flow at all, so without this check every
        // one of these would show "Awaiting Intake" forever here even
        // once its real per-item progress has moved well past that.
        // This dashboard doesn't (yet) show per-item detail, so this
        // stays honestly generic rather than trying to summarize it.
        badges.push({ label: 'Per-Item Tracking', tone: 'neutral' });
      } else if (!r.intake_verified_at) {
        badges.push({ label: 'Awaiting Intake', tone: 'amber', actionKey: 'intake' });
      } else if (r.has_intake_discrepancy && !r.intake_discrepancy_notified_at) {
        badges.push({ label: 'Intake Discrepancy', tone: 'danger', actionKey: 'notify' });
      } else {
        badges.push({ label: 'Processing', tone: 'accent', actionKey: 'release' });
      }
      if (this.isLateRelease(r)) badges.push({ label: 'Late', tone: 'danger' });
    }
    return badges;
  },

  async _loadReleased() {
    const wrap = document.getElementById('ho-released-list');
    try {
      const rows = await DB.listHandovers({ limit: 200 });
      const released = rows.filter(r => r.status === 'Released');
      document.getElementById('ho-released-count').textContent = released.length;
      if (released.length === 0) {
        wrap.innerHTML = `<div class="card card-pad empty-state" style="padding:18px;">Nothing waiting on department verification.</div>`;
        return;
      }
      wrap.innerHTML = released.map(r => `
        <div class="card card-pad" style="margin-bottom:10px;">
          <strong>${UI.escapeHtml(this._deptLabel(r))}</strong>
          <span class="hint" style="margin-left:8px;">released ${UI.fmtDateTime(r.released_at)} by ${UI.escapeHtml(r.released_by_name)}</span>
          ${r.load_contents && r.load_contents.length ? `<div style="margin-top:6px;"><button class="btn btn-sm" data-items-toggle="${r.id}">Items ▸</button><div id="ho-released-items-${r.id}" class="hint" style="display:none;margin-top:6px;">${this._renderItemsList(r.load_contents)}</div></div>` : ''}
          <div class="hint" style="margin-top:6px;color:var(--amber);">Waiting for ${UI.escapeHtml(this._deptLabel(r))} to verify receipt via the Releasing of Items window.</div>
        </div>
      `).join('');
      wrap.querySelectorAll('[data-items-toggle]').forEach(btn => {
        btn.addEventListener('click', () => {
          const target = document.getElementById(`ho-released-items-${btn.dataset.itemsToggle}`);
          const isHidden = target.style.display === 'none';
          target.style.display = isHidden ? 'block' : 'none';
          btn.textContent = isHidden ? 'Items ▾' : 'Items ▸';
        });
      });
    } catch (e) {
      wrap.innerHTML = `<div class="card card-pad empty-state">Couldn't load — offline or unreachable.</div>`;
    }
  },

  // Items CSSD hasn't yet physically confirmed receipt of — the new
  // step that happens before Processing effectively begins. For each,
  // CSSD enters what they actually counted per item (defaulting to
  // the submitted qty) and confirms.
  async _loadIntake() {
    const wrap = document.getElementById('ho-intake-list');
    try {
      const itemHandoverIds = await DB.listHandoverIdsWithItems();
      const rows = (await DB.listProcessingHandovers()).filter(r => !r.intake_verified_at && !itemHandoverIds.has(r.id));
      document.getElementById('ho-intake-count').textContent = rows.length;
      if (rows.length === 0) {
        wrap.innerHTML = `<div class="card card-pad empty-state" style="padding:18px;">Nothing waiting on intake verification.</div>`;
        return;
      }
      wrap.innerHTML = rows.map(r => `
        <div class="card card-pad pending-highlight" style="margin-bottom:10px;">
          <div style="display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:8px;">
            <strong>${UI.escapeHtml(this._deptLabel(r))}</strong>
            <span class="hint">submitted by ${UI.escapeHtml(r.submitted_by_name) || 'unknown'} · ${UI.fmtDateTime(r.received_at)}</span>
          </div>
          <table style="width:100%;margin-top:10px;">
            <thead><tr><th style="text-align:left;">Item</th><th style="text-align:left;">Submitted qty</th><th style="text-align:left;">Actually received</th></tr></thead>
            <tbody>
              ${(r.load_contents || []).map(it => `
                <tr>
                  <td>${UI.escapeHtml(it.name)}</td>
                  <td>${UI.escapeHtml(String(it.qty))}</td>
                  <td><input type="number" min="0" value="${UI.escapeHtml(String(it.qty))}" data-intake-qty="${r.id}:${it.id}" style="width:80px;"></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
          <div class="field field-full" style="margin-top:8px;"><label>Remarks (optional)</label><textarea data-intake-remarks="${r.id}" rows="2"></textarea></div>
          <div style="margin-top:8px;"><button class="btn btn-sm btn-primary" data-intake-confirm="${r.id}">Confirm Received</button></div>
        </div>
      `).join('');
      wrap.querySelectorAll('[data-intake-confirm]').forEach(btn => btn.addEventListener('click', async () => {
        const handoverId = btn.dataset.intakeConfirm;
        const r = rows.find(x => x.id === handoverId);
        const remarks = document.querySelector(`[data-intake-remarks="${handoverId}"]`).value.trim();
        let hasDiscrepancy = false;
        const items = (r.load_contents || []).map(it => {
          const input = document.querySelector(`[data-intake-qty="${handoverId}:${it.id}"]`);
          const intakeQty = parseInt(input.value, 10);
          if (isNaN(intakeQty) || intakeQty < it.qty) hasDiscrepancy = true;
          return { ...it, intake_qty: isNaN(intakeQty) ? 0 : intakeQty, intake_remarks: remarks || null };
        });
        const who = await IdentityConfirm.confirm('Confirm Received');
        if (!who) return;
        try {
          const result = await DB.confirmHandoverIntake(handoverId, items, hasDiscrepancy, who);
          UI.writeResultToast(result, hasDiscrepancy ? 'Confirmed — discrepancy flagged' : 'Confirmed received');
          this._loadIntake();
          this._loadIntakeDiscrepancies();
          this._loadOpen();
        } catch (e) { UI.toast('Failed: ' + e.message, true); }
      }));
    } catch (e) {
      wrap.innerHTML = `<div class="card card-pad empty-state">Couldn't load — offline or unreachable.</div>`;
    }
  },

  // Items where CSSD's own intake count came up short — flagged here
  // separately, distinct from Pending Balance (which is about the
  // DEPARTMENT'S later shortfall after CSSD releases something back).
  // Clicking Notify is itself the acknowledgment step — it moves the
  // item straight into normal Processing, no separate ack needed.
  async _loadIntakeDiscrepancies() {
    const wrap = document.getElementById('ho-intake-disc-list');
    try {
      const rows = (await DB.listProcessingHandovers()).filter(r => r.has_intake_discrepancy && !r.intake_discrepancy_notified_at);
      document.getElementById('ho-intake-disc-count').textContent = rows.length;
      if (rows.length === 0) {
        wrap.innerHTML = `<div class="card card-pad empty-state" style="padding:18px;">No unnotified intake discrepancies.</div>`;
        return;
      }
      wrap.innerHTML = rows.map(r => {
        const shortItems = (r.load_contents || []).filter(it => (it.intake_qty || 0) < it.qty);
        return `
        <div class="card card-pad" style="margin-bottom:10px;border-left:3px solid var(--red);">
          <strong>${UI.escapeHtml(this._deptLabel(r))}</strong>
          <span class="hint" style="margin-left:8px;">submitted by ${UI.escapeHtml(r.submitted_by_name) || 'unknown'} · ${UI.fmtDateTime(r.received_at)}</span>
          <ul style="margin:8px 0 0 18px;">
            ${shortItems.map(it => `<li>${UI.escapeHtml(it.name)} — submitted ${it.qty}, received ${it.intake_qty || 0}${it.intake_remarks ? ` — "${UI.escapeHtml(it.intake_remarks)}"` : ''}</li>`).join('')}
          </ul>
          <div style="margin-top:10px;"><button class="btn btn-sm btn-primary" data-intake-notify="${r.id}">Notify Department</button></div>
        </div>
      `;
      }).join('');
      wrap.querySelectorAll('[data-intake-notify]').forEach(btn => btn.addEventListener('click', async () => {
        const who = await IdentityConfirm.confirm('Notify Department');
        if (!who) return;
        try {
          const result = await DB.notifyIntakeDiscrepancy(btn.dataset.intakeNotify, who);
          UI.writeResultToast(result, 'Department notified');
          this._loadIntakeDiscrepancies();
          this._loadOpen();
        } catch (e) { UI.toast('Failed: ' + e.message, true); }
      }));
    } catch (e) {
      wrap.innerHTML = `<div class="card card-pad empty-state">Couldn't load — offline or unreachable.</div>`;
    }
  },

  // Release pathway — items whose Submission PINs are both already
  // confirmed but that CSSD hasn't yet marked ready. Marking ready is
  // what makes the two Release PIN buttons appear on the department
  // portal — this is deliberately a separate, explicit step, not
  // automatic, since a submitted item may still be mid-sterilization.
  async _loadItemsAwaitingReady() {
    const wrap = document.getElementById('ho-items-ready-list');
    try {
      const rows = await DB.listHandoverItemsAwaitingReady();
      document.getElementById('ho-items-ready-count').textContent = rows.length;
      if (rows.length === 0) {
        wrap.innerHTML = `<div class="card card-pad empty-state" style="padding:18px;">Nothing waiting to be marked ready.</div>`;
        return;
      }
      wrap.innerHTML = rows.map(r => `
        <div class="card card-pad" style="margin-bottom:10px;display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;">
          <div>
            <strong>${UI.escapeHtml(r.item_name)}</strong> <span class="hint">× ${r.qty}</span>
            <div class="hint" style="margin-top:4px;">submitted ${UI.fmtDateTime(r.cssd_submit_confirmed_at)}</div>
          </div>
          <button class="btn btn-sm btn-primary" data-mark-ready="${r.id}">Mark Ready for Release</button>
        </div>
      `).join('');
      wrap.querySelectorAll('[data-mark-ready]').forEach(b => b.addEventListener('click', async () => {
        const who = await IdentityConfirm.confirm('Mark Ready for Release');
        if (!who) return;
        try {
          const result = await DB.markHandoverItemReady(b.dataset.markReady, {
            ready_for_release_by_id: who.id,
            ready_for_release_by_name: who.name,
            ready_for_release_at: TrueTime.nowISO()
          });
          UI.writeResultToast(result, 'Marked ready for release');
          this._loadItemsAwaitingReady();
          this._loadWideDashboard(this._widePage || 'default');
          this._loadTable(); this._loadLate();
        } catch (e) { UI.toast('Failed: ' + e.message, true); }
      }));
    } catch (e) {
      wrap.innerHTML = `<div class="card card-pad empty-state">Couldn't load — offline or unreachable.</div>`;
    }
  },

  // Superuser only. Lists every handover item still open and lets a superuser close
  // the ones that were already dealt with outside the app. A closed-out item stops
  // alarming but is NOT recorded as released (no release time is invented).
  async _loadCloseout() {
    const box = document.getElementById('ho-closeout');
    if (!box) return;
    if (!Auth.currentStaff || Auth.currentStaff.role !== 'superuser') { box.classList.add('hidden'); return; }
    try {
      const [items, batches] = await Promise.all([DB.listHandoverItemsInProgress(), DB.listProcessingHandovers()]);
      const bBy = new Map(batches.map(b => [b.id, b]));
      const rows = items.filter(it => bBy.has(it.handover_id));
      if (!rows.length) { box.classList.add('hidden'); return; }
      box.classList.remove('hidden');
      const stage = it => it.ready_for_release_at ? (it.dept_release_confirmed_at ? 'waiting for CSSD PIN' : 'marked ready, waiting for department PIN') : 'not marked ready';
      box.innerHTML = `
        <details>
          <summary class="section-title" style="cursor:pointer;margin:0;">Close out old items <span class="count">${rows.length} open</span> <span class="hint" style="font-weight:400;">superuser only</span></summary>
          <div class="card card-pad" style="margin-top:10px;">
            <div class="hint" style="margin-bottom:10px;">For items that were already handed back or dealt with outside the app. They stop alarming. They are <strong>not</strong> recorded as released, so no release time is invented. Your name, the time and the reason are saved.</div>
            <div style="max-height:320px;overflow:auto;border:1px solid var(--line);border-radius:8px;padding:6px 10px;">
              ${rows.map(it => { const b = bBy.get(it.handover_id); return `
                <label style="display:flex;gap:10px;align-items:flex-start;padding:7px 0;border-top:1px solid var(--line);cursor:pointer;">
                  <input type="checkbox" data-closeout="${it.id}" style="margin-top:4px;">
                  <span><strong>${UI.escapeHtml(it.item_name)}</strong> <span class="hint">× ${it.qty}</span><br>
                  <span class="hint">${UI.escapeHtml(b.serial_number)} · ${UI.escapeHtml(this._deptLabel(b))} · submitted ${UI.fmtDate(new Date(this._itemSubmittedAt(it)).toISOString())} · ${stage(it)}</span></span>
                </label>`; }).join('')}
            </div>
            <div class="field" style="margin-top:12px;"><label>Reason <span class="hint">required, saved with the record</span></label>
              <input id="ho-closeout-reason" placeholder="e.g. Returned to OR before the release buttons worked on PCs"></div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
              <button class="btn btn-sm" id="ho-closeout-all">Tick all</button>
              <button class="btn btn-danger btn-sm" id="ho-closeout-go">Close out ticked items</button>
            </div>
          </div>
        </details>`;
      box.querySelector('#ho-closeout-all').addEventListener('click', () => box.querySelectorAll('[data-closeout]').forEach(c => { c.checked = true; }));
      box.querySelector('#ho-closeout-go').addEventListener('click', async () => {
        const ids = Array.from(box.querySelectorAll('[data-closeout]:checked')).map(c => c.dataset.closeout);
        const reason = box.querySelector('#ho-closeout-reason').value.trim();
        if (!ids.length) { UI.toast('Tick at least one item', true); return; }
        if (!reason) { UI.toast('Please give a reason', true); return; }
        const picked = rows.filter(it => ids.includes(it.id)).map(it => `${bBy.get(it.handover_id).serial_number} ${it.item_name}`);
        const r = await AuditLog.superuserAction('Close out old handover items', {
          action: 'handover.item_closeout', targetType: 'handover_items', targetLabel: `${ids.length} item${ids.length === 1 ? '' : 's'}`,
          reason, details: { count: ids.length, items: picked.slice(0, 40) }
        }, who => DB.closeOutHandoverItems(ids, reason, who));
        if (r && r.ok) {
          UI.toast(`${ids.length} item${ids.length === 1 ? '' : 's'} closed out`);
          this.render();
          if (typeof App !== 'undefined' && App._refreshNavBadges) App._refreshNavBadges();
        }
      });
    } catch (e) { box.classList.add('hidden'); }
  },

  // CSSD-side equivalent of the department portal's own "Recently
  // Released Items" — spans every department, since CSSD staff serve
  // all of them, not just one. Without this, an item just leaves
  // CSSD's own view the moment it's marked ready, with nothing
  // showing it was ever actually completed.
  async _loadRecentlyReleasedItems() {
    const wrap = document.getElementById('ho-items-recent-release-list');
    if (!wrap) return;
    try {
      const rows = await DB.listRecentlyReleasedItems();
      if (rows.length === 0) {
        wrap.innerHTML = `<div class="card card-pad empty-state" style="padding:18px;">Nothing released yet.</div>`;
        return;
      }
      const card = r => `
        <div class="card card-pad" style="margin-bottom:10px;">
          <div style="display:flex;justify-content:space-between;align-items:baseline;">
            <strong>${UI.escapeHtml(r.item_name)}</strong>
            <span class="hint">× ${r.qty}</span>
          </div>
          <div class="hint" style="margin:4px 0;">${r._batch ? UI.escapeHtml(this._deptLabel(r._batch)) + ' · ' + UI.escapeHtml(r._batch.serial_number) : 'Unknown batch'}</div>
          ${r.has_discrepancy
            ? `<div class="hint" style="color:var(--red);margin:4px 0;">Discrepancy — received ${r.received_qty} of ${r.qty}</div>`
            : ''}
          <div class="hint" style="margin-top:6px;">
            Dept confirmed by ${UI.escapeHtml(r.dept_release_confirmed_by_name)} · CSSD confirmed by ${UI.escapeHtml(r.cssd_release_confirmed_by_name)}
            <br>${UI.fmtDateTime(r.cssd_release_confirmed_at)}
          </div>
        </div>
      `;
      // Only the latest few show; the rest sit behind one tap so a busy day does not push the work below the fold.
      const SHOW = 4;
      wrap.innerHTML = rows.slice(0, SHOW).map(card).join('') +
        (rows.length > SHOW ? `<details><summary class="hint" style="cursor:pointer;margin:4px 0 10px;">Show ${rows.length - SHOW} more</summary>${rows.slice(SHOW).map(card).join('')}</details>` : '');
    } catch (e) {
      wrap.innerHTML = `<div class="card card-pad empty-state">Couldn't load — offline or unreachable.</div>`;
    }
  },

  async _loadOpen() {
    const wrap = document.getElementById('ho-open-list');
    try {
      // Only items that have cleared intake verification, and either
      // had no discrepancy or have already been notified about the one
      // they did have — Notify is itself the acknowledgment that moves
      // something into normal processing. This already, naturally
      // excludes batches from the new per-item flow too, without
      // needing an explicit check here — intake_verified_at is never
      // set by that flow at all, so this same condition already
      // covers it (unlike _loadIntake, which specifically needs the
      // opposite — items missing this field — and so needs the
      // explicit exclusion to tell the two apart).
      const rows = (await DB.listProcessingHandovers()).filter(r => r.intake_verified_at && (!r.has_intake_discrepancy || r.intake_discrepancy_notified_at));
      document.getElementById('ho-open-count').textContent = rows.length;
      if (rows.length === 0) {
        wrap.innerHTML = `<div class="card card-pad empty-state" style="padding:18px;">Nothing waiting on release.</div>`;
        return;
      }
      wrap.innerHTML = rows.map(r => `
        <div class="card card-pad pending-highlight" style="margin-bottom:10px;display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;">
          <div>
            <strong>${UI.escapeHtml(this._deptLabel(r))}</strong>
            <span class="hint" style="margin-left:8px;">submitted by ${UI.escapeHtml(r.submitted_by_name) || 'unknown'} · ${UI.fmtDateTime(r.received_at)}</span>
            ${r.load_contents && r.load_contents.length ? `<div style="margin-top:6px;"><button class="btn btn-sm" data-items-toggle="${r.id}">Items ▸</button><div id="ho-open-items-${r.id}" class="hint" style="display:none;margin-top:6px;">${this._renderItemsList(r.load_contents)}</div></div>` : ''}
          </div>
          <button class="btn btn-sm btn-primary" data-release="${r.id}">Mark Released</button>
        </div>
      `).join('');
      wrap.querySelectorAll('[data-items-toggle]').forEach(btn => {
        btn.addEventListener('click', () => {
          const target = document.getElementById(`ho-open-items-${btn.dataset.itemsToggle}`);
          const isHidden = target.style.display === 'none';
          target.style.display = isHidden ? 'block' : 'none';
          btn.textContent = isHidden ? 'Items ▾' : 'Items ▸';
        });
      });
      wrap.querySelectorAll('[data-release]').forEach(b => b.addEventListener('click', async () => {
        const who = await IdentityConfirm.confirm('Mark Released');
        if (!who) return;
        try {
          const result = await DB.releaseHandover(b.dataset.release, {
            status: 'Released',
            released_by_id: who.id,
            released_by_name: who.name,
            released_at: TrueTime.nowISO()
          });
          UI.writeResultToast(result, 'Marked Released');
          this._loadOpen();
          this._loadReleased();
          this._loadTable();
        } catch (e) { UI.toast('Failed: ' + e.message, true); }
      }));
    } catch (e) {
      wrap.innerHTML = `<div class="card card-pad empty-state">Couldn't load — offline or unreachable.</div>`;
    }
  },

  async _loadTable() {
    const tbody = document.getElementById('ho-tbody');
    try {
      const rows = (await DB.listHandovers({ from: UI.daysAgoStr(30), limit: 100 })).filter(r => !this.isLateRelease(r));
      // SearchBar's generic text filter expects plain string fields —
      // give it a flattened summary of item names instead of the
      // structured [{id,name,qty}] array directly (which would just
      // stringify to "[object Object]" and never actually match).
      rows.forEach(r => { r._itemsSearchText = (r.load_contents || []).map(it => it.name).join(' '); });
      this._tableRows = rows;
      SearchBar.wire('ho-search', (criteria) => this._renderTable(SearchBar.filter(rows, criteria, 'received_at', ['submitted_by_name', '_itemsSearchText', 'department', 'department_other'])));
      this._renderTable(rows);
    } catch (e) {
      tbody.innerHTML = `<tr><td colspan="7" class="empty-state">Couldn't load handovers.</td></tr>`;
    }
  },

  // ---------------- WIDE-SCREEN CONSOLIDATED DASHBOARD (>860px) ----------------
  // _widePage: 'default' (last 3 weeks) | 'expanded' (last 3 months) |
  // an integer >= 2 (each page is its own 3-month window further back).
  async _loadWideDashboard(page = 'default') {
    this._widePage = page;
    const tbody = document.getElementById('ho-wide-tbody');
    const to = UI.todayStr();
    let from;
    if (page === 'default') from = UI.daysAgoStr(21);
    else if (page === 'expanded') from = UI.daysAgoStr(90);
    else from = UI.daysAgoStr(90 * page); // page 2 = 90-180 days ago's window start
    const windowTo = (typeof page === 'number') ? UI.daysAgoStr(90 * (page - 1)) : to;
    try {
      const rows = await DB.listHandovers({ from, to: windowTo, limit: 2000 });
      rows.forEach(r => { r._itemsSearchText = (r.load_contents || []).map(it => it.name).join(' '); });
      this._wideRows = rows;
      // Fetched once here, not inside computeStatusBadges() itself —
      // that function is synchronous and called once per row per
      // render, so it can't make its own async DB call. Same set used
      // by _loadIntake()/_loadOpen() to distinguish a batch made via
      // the new per-item flow (never sets intake_verified_at) from a
      // genuinely old-style one, so this dashboard doesn't show the
      // misleading "Awaiting Intake" badge for the new kind forever.
      this._itemHandoverIds = await DB.listHandoverIdsWithItems();
      this._renderWideDashboard();
    } catch (e) {
      tbody.innerHTML = `<tr><td colspan="5" class="empty-state">Couldn't load: ${UI.escapeHtml(e.message)}</td></tr>`;
    }
  },

  _renderWideDashboard() {
    const tbody = document.getElementById('ho-wide-tbody');
    const search = (document.getElementById('ho-wide-search').value || '').toLowerCase().trim();
    const statusFilter = document.getElementById('ho-wide-status-filter').value;
    const rows = this._wideRows.filter(r => {
      const badges = this.computeStatusBadges(r);
      if (statusFilter && !badges.some(b => b.label === statusFilter)) return false;
      if (!search) return true;
      const haystack = `${r.serial_number} ${this._deptLabel(r)} ${r.submitted_by_name || ''} ${r._itemsSearchText}`.toLowerCase();
      return haystack.includes(search);
    });
    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" class="empty-state">No handovers match.</td></tr>`;
    } else {
      tbody.innerHTML = rows.map((r, i) => {
        const isAlarming = this.isOverdueNow(r);
        return `
        <tr class="${isAlarming ? 'row-alarm' : ''}">
          <td class="mono">${UI.escapeHtml(r.serial_number) || '—'}</td>
          <td>${UI.escapeHtml(this._deptLabel(r))}</td>
          <td>${UI.escapeHtml(r.submitted_by_name) || '—'}</td>
          <td>${UI.fmtDateTime(r.received_at)}</td>
          <td>
            ${this.computeStatusBadges(r).map(b => `<span class="badge ${b.tone === 'danger' ? 'badge-fail' : b.tone === 'success' ? 'badge-pass' : b.tone === 'amber' ? 'badge-worn' : 'badge-neutral'}" style="margin-right:4px;">${UI.escapeHtml(b.label)}</span>`).join('')}
            <button class="btn btn-sm" style="background:none;border:none;color:var(--brand);" data-wide-quickedit="${r.id}">Details ▸</button>
            <button class="btn btn-sm" data-wide-print="${r.id}">Print</button>
          </td>
        </tr>
        <tr id="ho-wide-qe-${r.id}" style="display:none;"><td colspan="5" style="padding:0;background:var(--surface-sunken);width:1px;overflow-x:auto;"></td></tr>
      `;
      }).join('');
      tbody.querySelectorAll('[data-wide-print]').forEach(btn => btn.addEventListener('click', () => this._printHandover(rows.find(r => r.id === btn.dataset.widePrint))));
      tbody.querySelectorAll('[data-wide-quickedit]').forEach(btn => btn.addEventListener('click', () => this._toggleWideQuickEdit(btn, rows.find(r => r.id === btn.dataset.wideQuickedit))));
    }
    const pWrap = document.getElementById('ho-wide-pagination');
    if (this._widePage === 'default') {
      pWrap.innerHTML = `<button class="btn btn-sm" id="ho-wide-seeall">See all — last 3 months</button>`;
      document.getElementById('ho-wide-seeall').addEventListener('click', () => this._loadWideDashboard('expanded'));
    } else {
      const pageNum = typeof this._widePage === 'number' ? this._widePage : 1;
      pWrap.innerHTML = `
        <button class="btn btn-sm" id="ho-wide-newer">${pageNum <= 1 ? 'Back to last 3 months' : 'Newer 3 months'}</button>
        <button class="btn btn-sm" id="ho-wide-older" style="margin-left:8px;">Older 3 months</button>
      `;
      document.getElementById('ho-wide-newer').addEventListener('click', () => this._loadWideDashboard(pageNum <= 1 ? 'expanded' : pageNum));
      document.getElementById('ho-wide-older').addEventListener('click', () => this._loadWideDashboard(pageNum + 1));
    }
  },

  // Shows whichever action form actually applies to this row's
  // primary open status — reuses the exact same confirm/notify/mark-
  // released logic the narrow-screen sections already use, just
  // rendered inline instead of in their own dedicated card.
  // Shows every event box that actually applies to this specific
  // transaction — a single reference can genuinely have several
  // (an intake shortfall that's already been notified, AND a
  // separate pending-balance situation found later, say) — not just
  // whichever one happens first. Each box only appears if its own
  // condition is actually true for this record.
  _toggleWideQuickEdit(btn, r) {
    const row = document.getElementById(`ho-wide-qe-${r.id}`);
    const isHidden = row.style.display === 'none';
    row.style.display = isHidden ? 'table-row' : 'none';
    btn.textContent = isHidden ? 'Details ▾' : 'Details ▸';
    if (!isHidden) return;
    const td = row.querySelector('td');
    let boxes = '';
    const isAlarming = this.isOverdueNow(r);

    // A per-item batch: show where each item stands. The buttons that move items
    // along (mark ready, and the two release PINs on the department portal) are
    // in the "Items" panel above the list, which is visible at every screen width.
    if (this.isPerItem(r)) {
      const stage = it => (it.closed_out_at && !it.cssd_release_confirmed_at) ? `Closed out by ${UI.escapeHtml(it.closed_out_by_name)} ${UI.fmtDateTime(it.closed_out_at)}: ${UI.escapeHtml(it.closed_out_reason)}`
        : it.cssd_release_confirmed_at ? `Released ${UI.fmtDateTime(it.cssd_release_confirmed_at)}${it.has_discrepancy ? ` · <span style="color:var(--red);">received ${it.received_qty} of ${it.qty}</span>` : ''}`
        : it.ready_for_release_at ? (it.dept_release_confirmed_at ? 'Department confirmed, waiting for the CSSD PIN on the department portal' : 'Marked ready, waiting for the department PIN on the department portal')
        : 'Submitted, waiting for CSSD to mark it ready';
      boxes += `<div class="card card-pad" style="margin-bottom:10px;"><strong>Items</strong>
        <table style="width:100%;margin:8px 0 0;"><tbody>${r._items.map(it => `<tr><td style="padding:4px 10px 4px 0;">${UI.escapeHtml(it.item_name)} <span class="hint">× ${it.qty}</span></td><td class="hint">${stage(it)}</td></tr>`).join('')}</tbody></table>
        ${this.isOpenBatch(r) ? '<div class="hint" style="margin-top:8px;">Act on open items in the Items panel at the top of this page.</div>' : ''}</div>`;
    }

    // Box: still awaiting CSSD's own intake count — excludes batches
    // from the new per-item flow, which never sets intake_verified_at
    // at all (see computeStatusBadges' same exclusion above) — those
    // would otherwise show this box, complete with a working "Confirm
    // Received" button that writes to the OLD system's fields,
    // alongside their real, separate per-item progress.
    if (r.status === 'Processing' && !r.intake_verified_at && !(this._itemHandoverIds && this._itemHandoverIds.has(r.id))) {
      boxes += `
        <div class="card card-pad ${isAlarming ? 'card-alarm' : ''}" style="margin-bottom:10px;">
          <strong>Awaiting Intake Verification</strong>
          <table style="width:100%;margin:8px 0;">
            <thead><tr><th style="text-align:left;">Item</th><th style="text-align:left;">Submitted</th><th style="text-align:left;">Actually received</th></tr></thead>
            <tbody>${(r.load_contents || []).map(it => `<tr><td>${UI.escapeHtml(it.name)}</td><td>${it.qty}</td><td><input type="number" min="0" value="${it.qty}" data-qe-qty="${it.id}" style="width:80px;"></td></tr>`).join('')}</tbody>
          </table>
          <textarea data-qe-remarks placeholder="Remarks (optional)" rows="2" style="width:100%;margin-bottom:8px;"></textarea>
          <div style="margin-top:8px;"><button class="btn btn-sm btn-primary" id="qe-confirm-intake" style="display:block;width:100%;text-align:center;">Confirm Received</button></div>
        </div>`;
    }

    // Box: an intake shortfall, either still needing notification or
    // already handled — the latter shown as history, not an action.
    // Only the "not yet notified" case can be the alarm's actual
    // cause — history is settled, nothing to glow about.
    if (r.has_intake_discrepancy) {
      const shortItems = (r.load_contents || []).filter(it => (it.intake_qty || 0) < it.qty);
      if (!r.intake_discrepancy_notified_at) {
        boxes += `
          <div class="card card-pad ${isAlarming ? 'card-alarm' : ''}" style="margin-bottom:10px;${isAlarming ? '' : 'border-left:3px solid var(--red);'}">
            <strong>Intake Discrepancy — Not Yet Notified</strong>
            <ul style="margin:8px 0 10px 18px;">${shortItems.map(it => `<li>${UI.escapeHtml(it.name)} — submitted ${it.qty}, received ${it.intake_qty || 0}</li>`).join('')}</ul>
            <div style="margin-top:8px;"><button class="btn btn-sm btn-primary" id="qe-notify">Notify Department</button></div>
          </div>`;
      } else {
        boxes += `
          <div class="card card-pad" style="margin-bottom:10px;">
            <strong>Intake Discrepancy</strong> <span class="hint">— department notified ${UI.fmtDateTime(r.intake_discrepancy_notified_at)}</span>
            <ul style="margin:8px 0 0 18px;">${shortItems.map(it => `<li>${UI.escapeHtml(it.name)} — submitted ${it.qty}, received ${it.intake_qty || 0}</li>`).join('')}</ul>
          </div>`;
      }
    }

    // Box: intake verified, no unnotified discrepancy — ready for CSSD to release
    if (r.status === 'Processing' && r.intake_verified_at && (!r.has_intake_discrepancy || r.intake_discrepancy_notified_at)) {
      boxes += `<div class="card card-pad ${isAlarming ? 'card-alarm' : ''}" style="margin-bottom:10px;"><button class="btn btn-sm btn-primary" id="qe-mark-released">Mark Released</button></div>`;
    }

    // Box: pending balance — same 3-stage workflow as the narrow-screen
    // section (awaiting CSSD review / awaiting department reverify /
    // unresolved awaiting a superuser's final call), scoped to just
    // this record's own items instead of every handover at once.
    if (r.has_pending_balance) boxes += this._renderBalanceBoxForHandover(r);

    td.innerHTML = `<div style="padding:14px 18px;">${boxes || this._renderHandoverDetails(r)}</div>`;

    const reload = () => this._loadWideDashboard(this._widePage);
    const confirmBtn = document.getElementById('qe-confirm-intake');
    if (confirmBtn) confirmBtn.addEventListener('click', async () => {
      const remarks = td.querySelector('[data-qe-remarks]').value.trim();
      let hasDiscrepancy = false;
      const items = (r.load_contents || []).map(it => {
        const qty = parseInt(td.querySelector(`[data-qe-qty="${it.id}"]`).value, 10);
        if (isNaN(qty) || qty < it.qty) hasDiscrepancy = true;
        return { ...it, intake_qty: isNaN(qty) ? 0 : qty, intake_remarks: remarks || null };
      });
      const who = await IdentityConfirm.confirm('Confirm Received');
      if (!who) return;
      try {
        const result = await DB.confirmHandoverIntake(r.id, items, hasDiscrepancy, who);
        UI.writeResultToast(result, 'Confirmed');
        reload();
      } catch (e) { UI.toast('Failed: ' + e.message, true); }
    });
    const notifyBtn = document.getElementById('qe-notify');
    if (notifyBtn) notifyBtn.addEventListener('click', async () => {
      const who = await IdentityConfirm.confirm('Notify Department');
      if (!who) return;
      try {
        const result = await DB.notifyIntakeDiscrepancy(r.id, who);
        UI.writeResultToast(result, 'Department notified');
        reload();
      } catch (e) { UI.toast('Failed: ' + e.message, true); }
    });
    const releaseBtn = document.getElementById('qe-mark-released');
    if (releaseBtn) releaseBtn.addEventListener('click', async () => {
      const who = await IdentityConfirm.confirm('Mark Released');
      if (!who) return;
      try {
        const result = await DB.releaseHandover(r.id, {
          status: 'Released', released_by_id: who.id,
          released_by_name: who.name, released_at: TrueTime.nowISO()
        });
        UI.writeResultToast(result, 'Marked Released');
        reload();
      } catch (e) { UI.toast('Failed: ' + e.message, true); }
    });
    td.querySelectorAll('[data-resolve-item]').forEach(b => b.addEventListener('click', () => this._resolveItem(...b.dataset.resolveItem.split('|'), 'resolved').then(reload)));
    td.querySelectorAll('[data-unresolve-item]').forEach(b => b.addEventListener('click', () => this._openUnresolvedModal(...b.dataset.unresolveItem.split('|'))));
    td.querySelectorAll('[data-final]').forEach(b => {
      const [handoverId, itemId, status] = b.dataset.final.split('|');
      b.addEventListener('click', () => this._openFinalModal(handoverId, itemId, status));
    });
  },

  // Per-item, since one handover can have some items already resolved
  // and others still at a different stage — same 3-stage split as the
  // narrow-screen Pending Balance section, just for one record.
  _renderBalanceBoxForHandover(r) {
    const isSuperuser = Auth.currentStaff.role === 'superuser';
    let html = '';
    (r.load_contents || []).forEach(it => {
      if ((it.received_qty ?? it.qty) >= it.qty) return;
      if (it.final_status) return;
      if (it.awaiting_reverification) {
        html += `
          <div style="margin-bottom:8px;padding:10px;background:rgba(27,110,120,0.06);border-radius:var(--radius);">
            ${UI.escapeHtml(it.name)} — released remaining ${it.reverify_qty}, waiting on the department to confirm receipt.
          </div>`;
      } else if (!it.cssd_action) {
        html += `
          <div style="margin-bottom:8px;padding:10px;background:var(--surface-sunken);border-radius:var(--radius);display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
            <div>${UI.escapeHtml(it.name)} — received ${it.received_qty} of ${it.qty}${it.verify_remarks ? ` · "${UI.escapeHtml(it.verify_remarks)}"` : ''}</div>
            <div style="display:flex;gap:8px;">
              <button class="btn btn-sm btn-primary" data-resolve-item="${r.id}|${it.id}">Resolve — release remaining</button>
              <button class="btn btn-sm" data-unresolve-item="${r.id}|${it.id}">Unresolved</button>
            </div>
          </div>`;
      } else if (it.cssd_action === 'unresolved') {
        html += `
          <div style="margin-bottom:8px;padding:10px;background:rgba(196,67,46,0.06);border-radius:var(--radius);">
            <div>${UI.escapeHtml(it.name)} — received ${it.received_qty} of ${it.qty}</div>
            <div class="hint">CSSD remarks: ${UI.escapeHtml(it.cssd_remarks) || '—'} · by ${UI.escapeHtml(it.cssd_action_by)}</div>
            ${isSuperuser ? `
              <div style="display:flex;gap:8px;margin-top:8px;">
                <button class="btn btn-sm btn-primary" data-final="${r.id}|${it.id}|final_resolved">Final Resolved</button>
                <button class="btn btn-sm" data-final="${r.id}|${it.id}|final_unresolved">Final Unresolved</button>
              </div>` : `<div class="hint" style="margin-top:6px;">Only a superuser can make this final.</div>`}
          </div>`;
      }
    });
    return html ? `<div class="card card-pad" style="margin-bottom:10px;border-left:3px solid var(--red);"><strong>Pending Balance</strong><div style="margin-top:8px;">${html}</div></div>` : '';
  },

  async _loadLate() {
    try {
      // Wide enough net to catch anything genuinely still Processing
      // (could be older than 30 days if it's been stuck a long while),
      // plus anything released within the recent window that took too
      // long to get there.
      const rows = (await DB.listHandovers({ limit: 1000 })).filter(r => this.isLateRelease(r));
      rows.forEach(r => { r._itemsSearchText = (r.load_contents || []).map(it => it.name).join(' '); });
      this._lateRows = rows;
      SearchBar.wire('ho-late-search', (criteria) => this._renderLateTable(SearchBar.filter(rows, criteria, 'received_at', ['_itemsSearchText', 'department', 'department_other'])));
      this._renderLateTable(rows);
    } catch (e) {
      const tbody = document.getElementById('ho-late-tbody');
      if (tbody) tbody.innerHTML = `<tr><td colspan="6" class="empty-state">Couldn't load: ${UI.escapeHtml(e.message)}</td></tr>`;
    }
  },

  _renderLateTable(rows) {
    const tbody = document.getElementById('ho-late-tbody');
    document.getElementById('ho-late-count').textContent = `${rows.length} shown`;
    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" class="empty-state">Nothing past the 3-day turnaround target.</td></tr>`;
      return;
    }
    tbody.innerHTML = rows.map(r => `
      <tr>
        <td class="mono">${UI.escapeHtml(r.serial_number) || '—'}</td>
        <td><strong>${UI.escapeHtml(this._deptLabel(r))}</strong></td>
        <td>${UI.fmtDateTime(r.received_at)}</td>
        <td>${this.batchReleasedAt(r) ? UI.fmtDateTime(this.batchReleasedAt(r)) : '<span class="badge badge-fail">Still Processing</span>'}</td>
        <td><button class="btn btn-sm" data-late-details-toggle="${r.id}">Details ▸</button></td>
        <td><button class="btn btn-sm" data-late-print="${r.id}">Print</button></td>
      </tr>
      <tr id="ho-late-details-row-${r.id}" style="display:none;"><td colspan="6" style="padding:14px 16px;background:var(--surface-sunken);width:1px;overflow-x:auto;">${this._renderHandoverDetails(r)}</td></tr>
    `).join('');
    tbody.querySelectorAll('[data-late-details-toggle]').forEach(btn => {
      btn.addEventListener('click', () => {
        const trWrap = document.getElementById(`ho-late-details-row-${btn.dataset.lateDetailsToggle}`);
        const isHidden = trWrap.style.display === 'none';
        trWrap.style.display = isHidden ? 'table-row' : 'none';
        btn.textContent = isHidden ? 'Details ▾' : 'Details ▸';
      });
    });
    tbody.querySelectorAll('[data-late-print]').forEach(btn => {
      btn.addEventListener('click', () => this._printHandover(rows.find(r => r.id === btn.dataset.latePrint)));
    });
  },

  _renderTable(rows, tbodyId = 'ho-tbody', countId = 'ho-count') {
    const tbody = document.getElementById(tbodyId);
    document.getElementById(countId).textContent = `${rows.length} shown`;
    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" class="empty-state">No handovers match.</td></tr>`;
      return;
    }
    tbody.innerHTML = rows.map(r => `
        <tr class="${r.status === 'Processing' ? 'pending-highlight' : ''}">
          <td class="mono">${UI.escapeHtml(r.serial_number) || '—'}</td>
          <td><strong>${UI.escapeHtml(this._deptLabel(r))}</strong></td>
          <td>${UI.escapeHtml(r.submitted_by_name) || '—'}</td>
          <td><span class="badge ${r.status === 'Processing' ? 'badge-open' : r.status === 'Released' ? 'badge-worn' : 'badge-resolved'}">${r.status}</span></td>
          <td>${UI.fmtDateTime(r.received_at)}</td>
          <td><button class="btn btn-sm" data-details-toggle="${r.id}">Details ▸</button></td>
          <td><button class="btn btn-sm" data-print="${r.id}">Print</button></td>
        </tr>
        <tr id="ho-details-row-${r.id}" style="display:none;"><td colspan="7" style="padding:14px 16px;background:var(--surface-sunken);width:1px;overflow-x:auto;">${this._renderHandoverDetails(r)}</td></tr>
      `).join('');
    tbody.querySelectorAll('[data-details-toggle]').forEach(btn => {
      btn.addEventListener('click', () => {
        const trWrap = document.getElementById(`ho-details-row-${btn.dataset.detailsToggle}`);
        const isHidden = trWrap.style.display === 'none';
        trWrap.style.display = isHidden ? 'table-row' : 'none';
        btn.textContent = isHidden ? 'Details ▾' : 'Details ▸';
      });
    });
    tbody.querySelectorAll('[data-print]').forEach(btn => {
      btn.addEventListener('click', () => this._printHandover(rows.find(r => r.id === btn.dataset.print)));
    });
  },

  _printHandover(r) {
    const rows = [
      ['Department', this._deptLabel(r)], ['Submitted by', r.submitted_by_name], ['Status', r.status],
      ['Submitted', UI.fmtDateTime(r.received_at)],
      ['Intake Verified', r.intake_verified_at ? `${UI.fmtDateTime(r.intake_verified_at)} by ${r.intake_verified_by_name || '—'}` : 'Not yet verified'],
      ['Intake Discrepancy', r.has_intake_discrepancy ? (r.intake_discrepancy_notified_at ? `Yes — department notified ${UI.fmtDateTime(r.intake_discrepancy_notified_at)}` : 'Yes — not yet notified') : 'None'],
      ['Released', r.released_at ? `${UI.fmtDateTime(r.released_at)} by ${r.released_by_name || '—'}` : '—'],
      ['Verified', r.received_verified_at ? `${UI.fmtDateTime(r.received_verified_at)} by ${r.received_verified_by_name || '—'}` : '—'],
      ['Remarks', r.remarks]
    ];
    const items = r.load_contents || [];
    const itemRows = items.map(it => {
      let line = `submitted ${it.qty}`;
      if (it.intake_qty != null) line += `, intake ${it.intake_qty}${it.intake_remarks ? ` (${it.intake_remarks})` : ''}`;
      if (it.received_qty != null) line += `, received ${it.received_qty}`;
      if (it.verify_remarks) line += ` — verify: ${it.verify_remarks}`;
      if (it.cssd_action) line += ` — CSSD ${it.cssd_action} by ${it.cssd_action_by} at ${UI.fmtDateTime(it.cssd_action_at)}${it.cssd_remarks ? ' (' + it.cssd_remarks + ')' : ''}`;
      if (it.final_status) line += ` — Final: ${it.final_status} by ${it.final_by} at ${UI.fmtDateTime(it.final_at)}${it.final_remarks ? ' (' + it.final_remarks + ')' : ''}`;
      return [it.name, line];
    });
    PrintReport.generate({
      title: 'INSTRUMENT/SUPPLIES HANDOVER REPORT',
      refNumber: r.serial_number,
      sections: [{ heading: 'Handover Details', rows }, { heading: 'Items — Full Transaction History', rows: itemRows.length ? itemRows : [['Items', '(none listed)']] }]
    });
  }
};

const HandoverHistoryView = {
  async render() {
    const container = document.getElementById('view-handover-history');
    const { tableWrap, setCount } = HistoryView.renderShell({
      container, title: 'Instrument/Supplies Handover — Full History', backView: 'handover',
      onFilterChange: (filters) => this._load(filters, setCount)
    });
    tableWrap.innerHTML = `
      <div class="table-wrap">
        <table>
          <thead><tr><th>Ref #</th><th>Department</th><th>Submitted by</th><th>Status</th><th>Received</th><th></th><th></th></tr></thead>
          <tbody id="ho-hist-tbody"><tr><td colspan="7" class="empty-state">Loading…</td></tr></tbody>
        </table>
      </div>
    `;
  },

  async _load(filters, setCount) {
    const tbody = document.getElementById('ho-hist-tbody');
    try {
      const rows = await DB.listHandovers({ from: filters.from, to: filters.to, limit: 1000 });
      const filtered = filters.search ? rows.filter(r => {
        const haystack = [r.serial_number, HandoverView._deptLabel(r), r.submitted_by_name].filter(Boolean).join(' ').toLowerCase();
        return haystack.includes(filters.search.toLowerCase());
      }) : rows;
      setCount(filtered.length);
      HandoverView._renderTable.call(HandoverView, filtered, 'ho-hist-tbody', 'hv-count');
    } catch (e) {
      tbody.innerHTML = `<tr><td colspan="7" class="empty-state">Couldn't load history: ${UI.escapeHtml(e.message)}</td></tr>`;
    }
  }
};
