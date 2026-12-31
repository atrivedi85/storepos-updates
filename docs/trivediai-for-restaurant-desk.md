# TrivediAI for Restaurant Desk

Restaurant Desk (the restaurant point of sale on a Windows PC) has a built-in assistant: staff type or say "add a modifier",
"change the price of the burger", "clock Maria in", and the assistant does it with Restaurant Desk's own tools.
This page is the doorway that lets that assistant use **TrivediAI**: the AI model on the owner's own Mac, reached through trivedipos.com.

Built Dec 22 2026 on branch `tai-restaurant-bridge`. **Not live until the owner says yes.**

## In plain words

- The restaurant's PC sends the question (and the list of things the assistant is able to do) to trivedipos.com.
- trivedipos.com passes it to the owner's Mac. The AI model there answers with words, or with "please do this: set_price(Burger, 9.50)".
- The answer goes back to the restaurant's PC. **The PC does the work** (changes the price, clocks the person in). The website and the
  Mac never change anything in a restaurant and never run a tool.
- The register keeps working without it: if the Mac is off, only the assistant stops answering.

## What the owner does

### 1. Update Trivedi Home on the Mac (once)

The Mac needs **Trivedi Home 1.33.0** or newer (`home/agent/trivedi_home.py`). There is no automatic update for it. After this branch is
on `main`, run the usual set-up line from `home/README.md` (step 1 of "Setting up a Mac") in Terminal on the Mac; it downloads the new
`trivedi_home.py` and runs `install.sh`, which keeps the key, the settings and the data and restarts the program. (Or Claude makes the
usual numbered file in `Documents/Trivedi AI` that does the same.) The Windows AI PC needs nothing for this.

Until the Mac is updated, Restaurant Desk gets a plain message ("...the program on the AI computer needs an update (update Trivedi Home
on the Mac)..."); nothing crashes and TrivediAI chat keeps working as before.

Optional settings in `~/TrivediHome/config.json` on the Mac (all have sensible values without being set):

| Setting | Meaning | When not set |
|---|---|---|
| `rawMax` | how many Restaurant Desk questions may be answered at the same time | 2 |
| `rawModel` | the model Restaurant Desk gets | the model already in memory, else the first that can call tools |
| `rawModels` | the only models Restaurant Desk may use | every tool-calling model on the chat list |

### 2. Make a key for each restaurant

1. Sign in on trivedipos.com and open **My account**.
2. In the box **Restaurant Desk AI keys**, type the restaurant's name and press **Make a key**.
3. The key (it starts with `rdk_`) is shown **once**. Press **Copy key**.
4. In Restaurant Desk open **Settings > AI**, pick **TrivediAI**, paste the key.

The box lists each key: name, made, last used, how many questions, on or off. **Switch off** stops a key at once (it can be switched on
again); **Delete** removes it for good. Who can make keys: a login with the TrivediAI box ticked in People and logins, and the site
owner. The site owner also sees a list "Keys made by other people" and can switch off or delete any of them. Unticking TrivediAI for a
login stops all its keys at once; deleting a login deletes its keys.

## What is kept, and what is not

| | Kept? |
|---|---|
| The questions, the answers, the restaurant's figures, the tool lists | **No.** Not stored and not logged, on the website or on the Mac. |
| The key itself | **No.** Only its fingerprint (SHA-256), so nobody can read a key back, not even the site owner. |
| Per key: name, who made it, when it was made, when it was last used, how many questions, how many were not answered, how many tokens | Yes (that is all). |
| In the website's log | Only "who made / switched off / deleted the key named X". |
| On the Mac | The answer lives in memory until the website has fetched it (then it is erased; at the latest a minute later). The Mac's log gets one line per question: the model's name, ok or failed, the token count. Never the words. |

The model is given **only** what Restaurant Desk sends: none of TrivediAI's own instructions, memory, web search, pictures, e-mail,
calendar or app look-ups. Uncensored models are never listed and never used here, even when asked for by name.

## The contract (for programmers)

Base URL: `https://trivedipos.com/api/tai/v1`. Code: `cloud/src/ai-openai.js`, `cloud/src/ai-keys.js`, Mac ops `ai_raw_models`,
`ai_raw_start`, `ai_raw_read`, `ai_raw_stop` in `home/agent/trivedi_home.py`.

- `GET /models` -> `{"object":"list","data":[{"id":"trivediai","object":"model","created":0,"owned_by":"trivediai"}, ...]}`.
  `trivediai` always exists and means "the server picks a chat model that can call tools". Real model names that can call tools may follow.
- `POST /chat/completions` -> OpenAI Chat Completions, the subset below.

**Sign-in:** `Authorization: Bearer rdk_<43 url-safe characters>`. Bad or missing key: 401. Key switched off, or TrivediAI no longer on
for the login (or the login is off): 403. The website cookie is not looked at on these addresses, and a key opens nothing else on the site.

**Request** (JSON, at most 1.5 MB):

```
{ "model": "trivediai", "messages": [...], "tools": [...], "tool_choice": "auto",
  "stream": true|false, "temperature": 0.2, "max_tokens": 2048 }
```

- `messages` (at most 400): roles `system` (`developer` is read as `system`), `user`, `assistant` (may carry `tool_calls`), `tool` (with the
  `tool_call_id` of an earlier tool call). Text only: a string, or a list of `{"type":"text","text":"..."}` parts. A picture part is refused (400).
- `tools`: up to 64, `{"type":"function","function":{"name","description","parameters"}}`; names are letters, digits, `-`, `_` (at most 64).
- `tool_choice`: `"auto"` (the usual). `"none"`: the model gets no tools. One named tool: the model gets only that tool.
  `"required"` is accepted and treated like `"auto"` (the model cannot be forced to call a tool).
- `temperature` 0 to 2. `max_tokens` (or `max_completion_tokens`): 2048 when not given, at most 8192.
- Unknown fields are ignored. `n` other than 1 is refused (400).

**Answer, not streaming:**

```
{"id":"chatcmpl-...","object":"chat.completion","created":1,"model":"<real model>",
 "choices":[{"index":0,"message":{"role":"assistant","content":"...","tool_calls":[
   {"id":"call_...","type":"function","function":{"name":"x","arguments":"{...json string...}"}}]},
   "finish_reason":"stop"|"tool_calls"|"length"}],
 "usage":{"prompt_tokens":0,"completion_tokens":0,"total_tokens":0}}
```

`tool_calls` is left out when there are none. `arguments` is always a JSON string. A tool call for a name that was not in the request's
`tools` is dropped.

**Answer, streaming** (`"stream": true`): `text/event-stream` with standard `chat.completion.chunk` lines (`data: {...}\n\n`): first a chunk
with `delta.role`, then `delta.content` pieces as the model writes, then each tool call whole in one chunk (`delta.tool_calls` with
`index`, `id`, `type`, `function.name`, `function.arguments`), then a chunk with `finish_reason`, then (only with
`"stream_options":{"include_usage":true}`) a chunk with empty `choices` and `usage`, then `data: [DONE]`. While the Mac is thinking a
comment line `: keep-alive` is sent every 10 seconds. If something goes wrong after the stream began, one `data: {"error":{...}}` line
comes before `data: [DONE]`. Anything that goes wrong before the model starts (busy, not connected, bad request) is a plain error answer.

**Errors** always look like `{"error":{"message":"plain words for a restaurant manager","type":"...","code":"..."}}`. Read `code`:

| HTTP | `code` | When |
|---|---|---|
| 400 | `invalid_request_error` | the request is not right (the message says what) |
| 401 | `invalid_api_key` | no key, or a wrong key |
| 403 | `access_denied` | the key is switched off, or TrivediAI is off for its login |
| 404 | `not_found` | another address under `/api/tai/v1/` |
| 413 | `request_too_large` | more than 1.5 MB |
| 429 | `rate_limit_exceeded` | more than 30 questions a minute from this key, or the Mac is busy (with `Retry-After` seconds) |
| 503 | `ai_offline` | the AI computer is not connected, did not answer, needs its update, or the model failed |
| 504 | `ai_timeout` | no complete answer within 120 seconds |

`type` is the usual OpenAI word for the kind of error (`invalid_request_error`, `authentication_error`, `permission_error`,
`rate_limit_error`, `server_error`).

**Limits:** 30 questions a minute per key; 120 seconds per answer; on the Mac at most `rawMax` (2) Restaurant Desk answers at the same
time, and none while the Mac is full with TrivediAI's own chats, is making a video, or has DeepSeek running: the owner's own chats come
first, and the restaurant gets 429 and tries again. 30 wrong keys in 5 minutes from one address locks that address out for 5 minutes.

**No browser access:** no `Access-Control-Allow-Origin` is ever sent, and a browser's preflight (`OPTIONS`) gets 405.

## Trying it

```
curl https://trivedipos.com/api/tai/v1/models -H "Authorization: Bearer rdk_..."
curl https://trivedipos.com/api/tai/v1/chat/completions -H "Authorization: Bearer rdk_..." -H "Content-Type: application/json" \
  -d '{"model":"trivediai","messages":[{"role":"user","content":"Say hello"}]}'
```

The official `openai` library works with `baseURL: "https://trivedipos.com/api/tai/v1"` and the key as `apiKey`.

Tests: `cloud/test/ai-openai.test.mjs`, `cloud/test/ai-keys-page.test.mjs`, `home/agent/test_raw_chat.py`.
