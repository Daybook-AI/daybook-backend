// Local scripts send an allowed Origin for state-changing requests.
module.exports = (url, options = {}) => {
  const headers = new Headers(options.headers);
  headers.set('origin', process.env.E2E_FRONTEND_ORIGIN || 'http://localhost:4200');
  return globalThis.fetch(url, { ...options, headers });
};
