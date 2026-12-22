'use strict';

/**
 * A stand-in for the TrivediAI doorway (trivedipos.com/api/tai/v1) for tests: a small HTTP server
 * on this computer that follows the contract (sign-in, /models, /chat/completions with and without
 * streaming, tool calls, keep-alive lines and each error). Nothing here talks to the internet.
 *
 * Each call to /chat/completions takes the next scripted reply:
 *   { text }                               a plain answer
 *   { toolCalls: [{ name, arguments }] }   arguments: an object, or a string sent exactly as given
 *   { error: 400|401|403|404|413|429|503|504, retryAfter, message, code } one of the contract's
 *                                          errors: the contract word is in error.code, the usual
 *                                          OpenAI kind in error.type
 *   { streamError: 503, text }             text first, then the error as one line inside the stream
 * plus optional { keepAlives: n } (comment lines before the answer), { delayMs } and { split: true }
 * (tool-call arguments in two fragments; the real service sends tool calls whole, at the end).
 * With nothing scripted it answers "OK".
 */
const http = require('node:http');
const { randomBytes } = require('node:crypto');

const MAX_BODY_BYTES = 1_500_000;

// status: [error.code (the contract word), error.type (the usual OpenAI kind), message]
const ERRORS = {
  400: ['invalid_request_error', 'invalid_request_error', 'That request could not be read.'],
  401: [
    'invalid_api_key',
    'authentication_error',
    'That key is not right. Copy it again from My account.',
  ],
  403: ['access_denied', 'permission_error', 'This key is switched off.'],
  404: ['not_found', 'invalid_request_error', 'That model is not available for this key.'],
  413: ['request_too_large', 'invalid_request_error', 'That is too much to send at once.'],
  429: ['rate_limit_exceeded', 'rate_limit_error', 'The AI is busy. Try again in a moment.'],
  503: ['ai_offline', 'server_error', 'The AI computer is not connected right now.'],
  504: ['ai_timeout', 'server_error', 'The AI took too long to answer.'],
};

function errorBody(status, override = {}) {
  const [code, type, message] = ERRORS[status] ?? ERRORS[400];
  return {
    error: {
      message: override.message ?? message,
      type: override.type ?? type,
      code: override.code ?? code,
    },
  };
}

function makeKey() {
  return `rdk_${randomBytes(48).toString('base64url').slice(0, 43)}`;
}

function sendError(res, status, extraHeaders = {}, override = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', ...extraHeaders });
  res.end(JSON.stringify(errorBody(status, override)));
}

function wireToolCalls(reply) {
  return (reply.toolCalls ?? []).map((call, index) => ({
    id: call.id ?? `call_${randomBytes(6).toString('hex')}`,
    type: 'function',
    index,
    function: {
      name: call.name,
      arguments:
        typeof call.arguments === 'string' ? call.arguments : JSON.stringify(call.arguments ?? {}),
    },
  }));
}

function splitInTwo(text) {
  const middle = Math.ceil(text.length / 2);
  return [text.slice(0, middle), text.slice(middle)].filter((part) => part !== '');
}

async function startMockTrivediAi(options = {}) {
  const state = {
    key: options.key ?? makeKey(),
    /** Keys that exist but were switched off: they get 403. */
    switchedOff: new Set(),
    /** Every chat request seen: { headers, body }. */
    requests: [],
    script: [],
    realModel: 'qwen3:14b',
  };
  const usage = { prompt_tokens: 42, completion_tokens: 7, total_tokens: 49 };

  const signedIn = (req, res) => {
    const match = /^Bearer (rdk_[A-Za-z0-9_-]{43})$/.exec(String(req.headers.authorization || ''));
    if (!match || (match[1] !== state.key && !state.switchedOff.has(match[1]))) {
      sendError(res, 401);
      return false;
    }
    if (state.switchedOff.has(match[1])) {
      sendError(res, 403);
      return false;
    }
    return true;
  };

  const answer = async (res, body, reply) => {
    if (reply.delayMs) await new Promise((resolve) => setTimeout(resolve, reply.delayMs));
    if (reply.error) {
      const headers =
        reply.retryAfter !== undefined ? { 'Retry-After': String(reply.retryAfter) } : {};
      return sendError(res, reply.error, headers, { message: reply.message, code: reply.code });
    }
    const calls = wireToolCalls(reply);
    const text = reply.text ?? (calls.length > 0 ? '' : 'OK');
    const finish = calls.length > 0 ? 'tool_calls' : 'stop';
    const id = `chatcmpl-${randomBytes(6).toString('hex')}`;
    if (!body.stream) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(
        JSON.stringify({
          id,
          object: 'chat.completion',
          created: 1,
          model: state.realModel,
          choices: [
            {
              index: 0,
              message: {
                role: 'assistant',
                content: text,
                ...(calls.length > 0
                  ? { tool_calls: calls.map(({ index: _index, ...call }) => call) }
                  : {}),
              },
              finish_reason: finish,
            },
          ],
          usage,
        }),
      );
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    const chunk = (delta, finishReason = null) =>
      res.write(
        `data: ${JSON.stringify({
          id,
          object: 'chat.completion.chunk',
          created: 1,
          model: state.realModel,
          choices: [{ index: 0, delta, finish_reason: finishReason }],
        })}\n\n`,
      );
    for (let i = 0; i < (reply.keepAlives ?? 0); i += 1) res.write(': keep-alive\n\n');
    chunk({ role: 'assistant', content: '' });
    for (const piece of text.match(/\S+\s*/g) ?? []) chunk({ content: piece });
    if (reply.streamError) {
      // A failure inside the stream: one error line, then the end marker.
      res.write(
        `data: ${JSON.stringify(errorBody(reply.streamError, { message: reply.message }))}\n\n`,
      );
      return res.end('data: [DONE]\n\n');
    }
    if (calls.length > 0 && !reply.split) {
      // The real service sends tool calls whole, in one chunk at the end of the stream.
      chunk({ tool_calls: calls });
    }
    for (const call of reply.split ? calls : []) {
      const [first = '', second] = splitInTwo(call.function.arguments);
      chunk({
        tool_calls: [
          {
            index: call.index,
            id: call.id,
            type: 'function',
            function: { name: call.function.name, arguments: first },
          },
        ],
      });
      res.write(': keep-alive\n\n');
      if (second !== undefined) {
        chunk({ tool_calls: [{ index: call.index, function: { arguments: second } }] });
      }
    }
    chunk({}, finish);
    if (body.stream_options && body.stream_options.include_usage) {
      res.write(
        `data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created: 1, model: state.realModel, choices: [], usage })}\n\n`,
      );
    }
    res.end('data: [DONE]\n\n');
  };

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname.replace(/\/+$/, '');
    if (!path.startsWith('/api/tai/v1')) {
      res.writeHead(404);
      return res.end();
    }
    if (req.method === 'GET' && path === '/api/tai/v1/models') {
      if (!signedIn(req, res)) return undefined;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(
        JSON.stringify({
          object: 'list',
          data: [
            { id: 'trivediai', object: 'model', owned_by: 'trivediai' },
            { id: state.realModel, object: 'model', owned_by: 'trivediai' },
          ],
        }),
      );
    }
    if (req.method !== 'POST' || path !== '/api/tai/v1/chat/completions') {
      return sendError(res, 400);
    }
    const parts = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (part) => {
      size += part.length;
      if (size > MAX_BODY_BYTES) tooLarge = true;
      else parts.push(part);
    });
    req.on('end', () => {
      if (!signedIn(req, res)) return;
      if (tooLarge) return void sendError(res, 413);
      let body;
      try {
        body = JSON.parse(Buffer.concat(parts).toString('utf8'));
      } catch {
        return void sendError(res, 400);
      }
      if (!body || !Array.isArray(body.messages) || (body.n !== undefined && body.n !== 1)) {
        return void sendError(res, 400);
      }
      if (Array.isArray(body.tools) && body.tools.length > 64) return void sendError(res, 400);
      state.requests.push({ headers: req.headers, body });
      const reply = state.script.shift() ?? { text: 'OK' };
      void answer(res, body, reply).catch(() => res.destroy());
    });
    return undefined;
  });

  await new Promise((resolve) => server.listen(options.port ?? 0, '127.0.0.1', resolve));
  const port = server.address().port;
  return {
    ...state,
    state,
    port,
    baseUrl: `http://127.0.0.1:${port}/api/tai/v1`,
    get key() {
      return state.key;
    },
    requests: state.requests,
    /** Queue the next replies, in order. */
    next: (...replies) => {
      state.script.push(...replies);
    },
    reset: () => {
      state.requests.length = 0;
      state.script.length = 0;
    },
    switchOff: (key) => state.switchedOff.add(key),
    switchOn: (key) => state.switchedOff.delete(key),
    setKey: (key) => {
      state.key = key;
    },
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections?.();
        server.close(resolve);
      }),
  };
}

module.exports = { startMockTrivediAi, makeTrivediAiKey: makeKey };
