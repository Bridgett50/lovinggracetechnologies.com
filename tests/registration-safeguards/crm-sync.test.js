/**
 * CRM synchronization check (isolated, files exported from Drive, read only).
 * Verifies the prepared final transaction: append-only positions, real sheetIds,
 * no duplicate or colliding IDs, exclusions, and that website submissions
 * (attendee registrations) are not part of the institutional CRM transaction.
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

// The migration files hold institutional contact details, so they are kept in the
// March Drive, not in this public repository. Point GKHN_MIGRATION_DIR at a local
// copy to run these checks; otherwise they are skipped.
const MIG = process.env.GKHN_MIGRATION_DIR || path.join(__dirname, '..', '..', 'migration');
const TX = path.join(MIG, 'GKHN-TECH-004_Final_Import_Transaction_for_Owner_Approval.json');
const REC = path.join(MIG, 'reconciliation_report.json');
const available = fs.existsSync(TX) && fs.existsSync(REC);
const tx = available ? JSON.parse(fs.readFileSync(TX, 'utf8')) : { summary: {}, mapping: [], excluded: [], batchUpdate: { requests: [] } };
const rec = available ? JSON.parse(fs.readFileSync(REC, 'utf8')) : { destination: {} };
const maybe = available ? test : test.skip;

const REAL_SHEET_IDS = { Documents: 300000018, Churches: 300000007, Organizations: 300000008, 'State Delegations': 300000009, 'International Delegations': 300000010, Outreach: 300000004, 'Master Research': 300000002 };

maybe('crm: final transaction is prepared only and not executed', () => {
  assert.match(tx.status, /NOT EXECUTED/);
});

maybe('crm: 396 Grok package rows plus 74 historical rows = 470, all unique', () => {
  assert.equal(tx.summary.grok_package_rows_included, 396);
  assert.equal(tx.summary.historical_rows_included, 74);
  assert.equal(tx.mapping.length, 470);
  assert.equal(new Set(tx.mapping.map((m) => m.tab + '|' + m.id)).size, 470);
});

maybe('crm: exclusions are the 26 package rows (16 state HOLD, 10 Master Research)', () => {
  assert.equal(tx.excluded.length, 26);
  const c = {};
  tx.excluded.forEach((e) => { c[e.tab] = (c[e.tab] || 0) + 1; });
  assert.deepEqual(c, { 'State Delegations': 16, 'Master Research': 10 });
  const overlap = tx.excluded.filter((e) => tx.mapping.some((m) => m.tab === e.tab && m.id === e.id));
  assert.equal(overlap.length, 0);
});

maybe('crm: batch uses the real Master CRM sheetIds and appends below existing rows', () => {
  for (const r of tx.batchUpdate.requests) {
    const sid = r.updateCells.range.sheetId;
    const tab = Object.keys(REAL_SHEET_IDS).find((t) => REAL_SHEET_IDS[t] === sid);
    assert.ok(tab, 'sheetId ' + sid);
    const start = r.updateCells.range.startRowIndex + 1;
    assert.equal(start, rec.destination[tab].master_last_nonempty_row + 1, tab);
    assert.equal(r.updateCells.range.endRowIndex - r.updateCells.range.startRowIndex, r.updateCells.rows.length);
    assert.equal(r.updateCells.range.endColumnIndex, 13, 'only the 13 CRM columns');
  }
});

maybe('crm: no ID collisions with existing Master CRM records and no duplicate IDs in Codex transaction', () => {
  assert.deepEqual(rec.id_collisions_with_master_crm, []);
  assert.deepEqual(rec.duplicate_ids_in_codex, []);
});

maybe('crm: Codex 317 package rows match the latest package content exactly', () => {
  assert.deepEqual(rec.codex_content_mismatch_vs_package, []);
});

maybe('crm: historical rows keep historical status labels', () => {
  const h = tx.mapping.filter((m) => m.origin.startsWith('Recovered historical'));
  assert.equal(h.length, 74);
  h.forEach((m) => assert.match(m.import_eligibility, /HISTORICAL RECORD/));
});

maybe('crm: state distribution status is preserved and not upgraded', () => {
  const st = tx.mapping.filter((m) => m.tab === 'State Delegations');
  const c = {};
  st.forEach((m) => { c[m.distribution_research_status] = (c[m.distribution_research_status] || 0) + 1; });
  // 148 importable state rows: 71 verified (69 channel + 2 communications department), 58 partial, 19 unverified
  assert.equal(c['VERIFIED CHANNEL'] + c['VERIFIED COMMUNICATIONS DEPARTMENT'], 71);
  assert.equal(c['PARTIAL'], 58);
  assert.equal(c['UNVERIFIED'], 19);
  assert.deepEqual(rec.state_distribution_package_vs_del002_differences, []);
});

maybe('crm sync: no website registration or attendee submission rows are in the institutional transaction', () => {
  const bad = tx.mapping.filter((m) => /^(SUB-|GKHN-\d{6}$)/.test(m.id) || m.tab === 'Attendees');
  assert.equal(bad.length, 0);
});
