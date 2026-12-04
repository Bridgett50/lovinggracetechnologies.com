/**
 * Simulated stand-in for the EXISTING deployed ticket logic (Version 5).
 *
 * The deployed Apps Script source could not be read (see RECOVERY notes), so
 * this is NOT a copy of it. It models only the behaviours documented in the
 * source CRM Documents rows 1157, 1159 and 1161:
 *   - independent ticket allocator in Script Properties with a floor;
 *   - one ticket per person, per event, vigil tickets before march tickets;
 *   - separate claim key per ticket;
 *   - HTML email with PDF attachment;
 *   - claim page shows a masked email.
 * It exists so the guard layer can be exercised end to end in isolation.
 */
'use strict';
const crypto = require('crypto');
const { MockSheet } = require('./gas-mocks');

const SUBMISSION_HEADERS = ['Timestamp', 'Submission ID', 'Form', 'Status', 'Visitor email', 'name', 'email', 'city', 'state', 'participation', 'tickets_vigil', 'tickets_march'];
const TICKET_HEADERS = ['Ticket number', 'Name', 'City', 'State', 'Email', 'Registered', 'Checked in', 'Submission ID', 'Claim key', 'Event'];

class SimulatedExistingTicketSystem {
  constructor(services, options) {
    options = options || {};
    this.services = services;
    this.submissions = new MockSheet('Submissions', SUBMISSION_HEADERS);
    this.tickets = new MockSheet('Ticket List', TICKET_HEADERS);
    this.props = services.props;
    if (this.props.getProperty('TICKET_COUNTER') === null) this.props.setProperty('TICKET_COUNTER', String(options.counterFloor || 17));
    this.pdfMode = 'ok';
    this.bySubmission = new Map();
  }

  nextTicketNumber() {
    const n = Number(this.props.getProperty('TICKET_COUNTER')) + 1;
    this.props.setProperty('TICKET_COUNTER', String(n));
    return 'GKHN-' + String(n).padStart(6, '0');
  }

  ticketNumberCounts() {
    const counts = {};
    for (let i = 1; i < this.tickets.rows.length; i++) {
      const n = String(this.tickets.rows[i][0]);
      counts[n] = (counts[n] || 0) + 1;
    }
    return counts;
  }

  /** Existing allocation: stores submission and issues per-event tickets. */
  allocate(params, submissionId) {
    const S = require('../../apps-script/registration-safeguards/RegistrationSafeguards.gs');
    const vigil = Number(params.tickets_vigil);
    const march = Number(params.tickets_march);
    const t = this.services.now().toISOString();
    this.submissions.appendRow([t, submissionId, 'attend', 'RECEIVED', params.email, params.name, params.email, params.city, params.state, (params.participation || []).join('; '), vigil, march]);
    const issued = [];
    for (const [count, event] of [[vigil, 'Prayer Vigil'], [march, 'March and Rally']]) {
      for (let i = 0; i < count; i++) {
        const number = this.nextTicketNumber();
        const claim = crypto.randomUUID() + crypto.randomUUID();
        this.tickets.appendRow([number, S.sanitizeCell(params.name), params.city, params.state, params.email, t, '', submissionId, claim, event]);
        issued.push({ number, event, claim });
      }
    }
    this.bySubmission.set(submissionId, { params, tickets: issued });
    return issued;
  }

  renderTicketHtml(submissionId) {
    const rec = this.bySubmission.get(submissionId);
    return '<html><body>' + rec.tickets.map((t) => '<div class="ticket">' + t.number + ' ' + t.event + '</div>').join('') + '</body></html>';
  }

  renderPdf(submissionId) {
    if (this.pdfMode === 'fail') throw new Error('PDF generation failed (synthetic)');
    const rec = this.bySubmission.get(submissionId);
    // Minimal synthetic PDF with one page object per ticket.
    const pages = rec.tickets.map((_, i) => (3 + i) + ' 0 obj << /Type /Page >> endobj').join('\n');
    return Buffer.from('%PDF-1.4\n' + pages + '\n%%EOF\n');
  }

  /** Existing delivery: confirmation email with HTML tickets and PDF. */
  deliver(submissionId) {
    const rec = this.bySubmission.get(submissionId);
    let pdfState = 'generated';
    let pdf = null;
    try { pdf = this.renderPdf(submissionId); } catch (e) { pdfState = 'failed'; }
    let emailState = 'sent';
    try {
      this.services.mail.sendEmail({ to: rec.params.email, subject: 'Your free tickets (synthetic test)', htmlBody: this.renderTicketHtml(submissionId), attachments: pdf ? [{ name: 'tickets.pdf', bytes: pdf }] : [] });
    } catch (e) {
      emailState = /timeout/i.test(String(e.message)) ? 'unknown' : 'failed';
    }
    return { email: emailState, pdf: pdfState };
  }

  claimPage(ticketNumber, claimKey) {
    for (let i = 1; i < this.tickets.rows.length; i++) {
      const r = this.tickets.rows[i];
      if (r[0] === ticketNumber && r[8] === claimKey) {
        const S = require('../../apps-script/registration-safeguards/RegistrationSafeguards.gs');
        return { found: true, ticket: r[0], event: r[9], name: r[1], email: S.maskEmail(r[4]) };
      }
    }
    return { found: false };
  }
}

module.exports = { SimulatedExistingTicketSystem };
