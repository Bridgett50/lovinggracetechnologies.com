/**
 * Isolated end-to-end endpoint: guard layer + simulated existing ticket system.
 * Mirrors the integration described in RegistrationSafeguards.gs. Synthetic only.
 */
'use strict';
const S = require('../../apps-script/registration-safeguards/RegistrationSafeguards.gs');

function first(params, name) {
  const v = params[name];
  return Array.isArray(v) ? v[0] : v;
}

function handleAttendPost(params, services, existing) {
  const guard = S.beginRegistration(params, services);
  if (!guard.proceed) return guard.response;
  let issued;
  try {
    issued = existing.allocate(params, guard.submissionId);
  } catch (e) {
    S.completeRegistration(guard, { allocated: false }, services);
    return { status: 'error', code: 'STORAGE_FAILED_RETRY', submissionId: guard.submissionId };
  }
  const delivery = existing.deliver(guard.submissionId);
  services.existingTicketNumbers = () => existing.ticketNumberCounts();
  const done = S.completeRegistration(guard, {
    allocated: true,
    tickets: issued.map((t) => ({ number: t.number, event: t.event })),
    email: delivery.email,
    pdf: delivery.pdf,
    result: { tickets: issued.map((t) => ({ number: t.number, event: t.event })) }
  }, services);
  return {
    status: 'ok',
    code: done.state === 'COMPLETED' ? 'REGISTERED' : done.state,
    submissionId: guard.submissionId,
    tickets: issued.map((t) => ({ number: t.number, event: t.event })),
    delivery
  };
}

module.exports = { handleAttendPost, first };
