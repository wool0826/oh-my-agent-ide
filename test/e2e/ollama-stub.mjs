// A stand-in Ollama server on 127.0.0.1 (T-0365), as telegram-stub.mjs stands in for Telegram: /api/version,
// /api/tags, /api/show and /api/ps, with an optional API key it checks like ollama.com (Bearer, 401 otherwise).
import http from 'node:http';

export async function startOllamaStub({ key = '', models = [
  { name: 'qwen3-coder:30b', caps: ['completion', 'tools'], ctx: 262144 },
  { name: 'nomic-embed-text:latest', caps: ['embedding'], ctx: 8192 },
], loadedCtx = null } = {}) {
  const state = { key, models, loadedCtx, calls: [] };
  const reply = (res, status, body) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      state.calls.push(req.url);
      if (state.key && req.headers.authorization !== `Bearer ${state.key}`) return reply(res, 401, { error: 'unauthorized' });
      if (req.url === '/api/version') return reply(res, 200, { version: '0.40.21' });
      if (req.url === '/api/tags') return reply(res, 200, { models: state.models.map((m) => ({ name: m.name, model: m.name })) });
      if (req.url === '/api/ps') return reply(res, 200, { models: state.loadedCtx ? [{ name: state.models[0].name, context_length: state.loadedCtx }] : [] });
      if (req.url === '/api/show' && req.method === 'POST') {
        const m = state.models.find((x) => x.name === JSON.parse(body || '{}').model);
        if (!m) return reply(res, 404, { error: 'model not found' });
        return reply(res, 200, { capabilities: m.caps, model_info: { 'arch.context_length': m.ctx } });
      }
      return reply(res, 404, { error: 'not found' });
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  return { url, state, close: () => new Promise((r) => server.close(r)) };
}
