// Preloaded into the server under test (node --import) so tool calls never
// reach the real Teamleader API: companies.list succeeds, deals.list fails.
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input.url;
  if (url.startsWith('https://api.focus.teamleader.eu/')) {
    if (url.endsWith('/companies.list')) {
      return new Response(JSON.stringify({ data: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return new Response(JSON.stringify({ errors: [{ status: 500, title: 'Fake failure' }] }), {
      status: 500,
      headers: { 'content-type': 'application/json' },
    });
  }
  return realFetch(input, init);
};
