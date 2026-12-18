// Keep actionable locations without copying customer input or upstream response bodies.
export const diagnosticRoute = req => {
  const template = req.route?.path;
  if (typeof template !== 'string') return '/[unmatched]';
  const prefix = String(req.originalUrl || '').match(/^\/api\/[a-z][a-z-]*(?=\/|\?|$)/i)?.[0] || '';
  return template.startsWith('/api/') ? template : prefix + template;
};

export const diagnosticError = (err, code) => {
  const label = /^[A-Z][A-Z_0-9]{0,79}$/.test(code) ? code : 'SERVER_ERROR';
  const safe = new Error(label);
  // Native errors can include arbitrarily long multiline messages, including the request.
  const frames = String(err?.stack || '').split('\n')
    .filter(line => /^\s+at .+:[0-9]+:[0-9]+\)?$/.test(line) && !/[?#]/.test(line))
    .slice(0, 20);
  safe.stack = ['Error: ' + label, ...frames].join('\n');
  return safe;
};

export const scrubDiagnosticEvent = event => {
  if (event.request) event.request = { method: event.request.method };
  delete event.user;
  delete event.breadcrumbs;
  return event;
};
