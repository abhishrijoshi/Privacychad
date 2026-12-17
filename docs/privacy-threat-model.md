# Privacy guard: threat model

The privacy guard hides **who you are** from model providers. It does **not** hide **what you
ask**. This page says exactly what each side can see.

Turn it on with `PRIVACY_GUARD=redact` (the default) or `strict`. `infra/privacy/.env.privacy` is a
preset that also turns off telemetry and turns on encryption at rest.

## How it works

Every bot model call passes through one function, `observedPiStream`
(`packages/adapters/src/runtime/pi/usage/pi-usage.ts`). Before a request leaves, the guard:

1. **Finds personal details and secrets** in the system prompt, messages, tool results and
   tool-call arguments, using rules in `packages/adapters/src/privacy/pii-detect.ts`.
   - **Contact:** emails, phone numbers, street addresses, postal codes.
   - **Identity:** Aadhaar, PAN, SSN, passport and driving-licence numbers, vehicle
     registrations, dates of birth.
   - **Financial:** card numbers (Luhn-checked), IBANs (checksum-checked), bank account and IFSC
     codes, UPI IDs.
   - **Device and location:** IP addresses, MAC addresses, GPS coordinates.
   - **Names:** the people and places listed in `PRIVACY_KNOWN_NAMES`.
   - **Names and places the rules miss** (`PRIVACY_MODEL=on`): small models on the server
     (`packages/adapters/src/privacy/pii-model.ts`) read what people wrote, meaning the
     instructions and user messages, and find people and neighbourhoods, streets and landmarks.
     - Text typed all in lowercase goes to bert-base-NER-uncased; everything else goes to
       distilbert-NER. Both are int8 ONNX.
     - Countries, states, big cities and famous landmarks stay visible.
     - A name or place it finds is hidden everywhere it recurs in the run, tool results included.
     - It doesn't read tool results itself, so public names in pages and mail stay readable.
     - If the model is missing, too slow or fails, the rules still run.
   - **Secrets:**
     - API keys in known formats: Anthropic, OpenAI, OpenRouter, GitHub, GitLab, AWS, Google,
       Slack, Stripe, Hugging Face.
     - JWTs, private keys, bearer tokens, and passwords in URLs or query strings.
     - `password=` / `api_key=`-style assignments.
     - Every secret value the run already knows, matched exactly: model keys, bot secrets and
       vault items.
2. **Swaps each one for a realistic fake** that stays the same for the whole run.
   - The fakes come from reserved or invalid ranges where they exist, so a fake is not a real
     person's: `example.com` emails, `555-01xx` phone numbers, documentation IP and MAC ranges,
     and IDs from invalid ranges.
   - A fake keeps the real value's shape: its length, spacing and, for phone numbers, the country
     code if you wrote one. The provider can see that shape.
   - A value gets the same fake however it is written, and stays hidden when it recurs without the
     label that first gave it away.
   - Within one chat, a value gets the same fake in every run, so the provider's prompt cache can
     be reused. The fake is picked by a keyed hash of the value, with a key derived from the
     server's `BETTER_AUTH_SECRET` and the chat's id: another chat gets unrelated fakes, and
     without that secret nobody can tell which value a fake stands for.
   - Secrets become keys of the same shape, such as `sk-ant-…FAKE…`.
3. **Strips fingerprint headers** from the request: the SDK's `x-stainless-*` headers (OS,
   architecture, runtime and SDK versions), `x-forwarded-*`, `via`, and the user agent. The
   OpenRouter integration also stops sending your account id.
4. **Records the request in the audit log** as a `model.request` event: the provider, host and
   model, how many details of each kind were swapped, and how many headers were stripped. It never
   records content.

When the reply streams back, the guard swaps the real values back in:

- **What you read** gets your real details back. Secrets stay as fakes in chat text.
- **Tool calls** get the real values, secrets included, because tools run locally and need them.
  In `strict` mode, secrets are sent as `[REDACTED_SECRET_n]` and never restored.
- **Any usual layout** is recognised, because models and forms rewrite values: other spacing,
  dashes, brackets or capitals, a country code added or dropped, common date formats, a first or
  last name alone, a link-encoded email, a base64 login. The real value takes the same layout.
- **A fake that comes back altered or in pieces stops the tool call**
  (`packages/adapters/src/privacy/leftover-fakes.ts`). The bot is told to use the whole value or
  to ask you, and the log names only the kind of detail. Very short pieces, such as two or three
  digits typed one box at a time, can't be recognised and may still get through. A birth date
  whose day and month could be swapped (`12/03/1994`) is only rewritten in the same order.

**Screenshots** of a bot's computer are covered before they are taken
(`packages/adapters/src/runs/tools/run-screen-cover.ts`), once the run has details to hide:

- The bot's browser finds the run's real values in every page and frame in view, and draws dots or
  grey blocks over them. The page is put back right after the capture. The values reach the browser
  over stdin, never a command line or a log, and the site's own scripts can't read them.
- The page is then checked again. If a detail was showing uncovered, or the check can't be
  finished, the screenshot is thrown away and the bot is told to read the page as text instead.
- No screenshot is taken while another desktop app, an open dropdown or menu, or a PDF is showing,
  or when the page's address or title holds a detail: those can't be covered.
- A screenshot kept from an earlier turn is not sent again while the guard is on.
- **Still visible to the provider:** details drawn inside pictures, video or canvas areas, or in
  closed shadow roots; details the guard never recognised; images and files you attach; and
  screenshots of your own computer, if you connected one. A screenshot a bot attaches to the chat
  shows your real details to you.

The swap table lives only in the process's memory. It is never written to disk, logs or the
database, and it expires six hours after the run last used it.

To see what a request swapped, set `PRIVACY_SHOW_SWAPS=true`. Each request then prints its swaps to
the server's terminal, with real values masked (`al••••••om`, `ghp_…6789`) next to the fakes the
provider got. This goes straight to the terminal, not through the logger, so no log or telemetry
sink receives it.

To see why a provider's prompt cache was not reused, set `PRIVACY_CACHE_DEBUG=true`. Each request
then prints, with no content, the first part that differs from the chat's previous request (tools,
system prompt or message number) and whether the privacy guard caused the change.

In the app, turn on **Settings → Labs → Privacy activity** for a page that lists your own model
requests in the open Space, with the same masked values and fakes. While the lab is on, each request
saves one row in `privacy_activity`. The swap list in that row is encrypted with the Space's
content key, and only you can read it (row-level security checks both the Space and the user). Rows
are deleted after 7 days. Nothing is saved while the lab is off.

## Instructions hidden in what bots read

With `PRIVACY_INJECTION_GUARD=on`, every tool result that counts as outside content (pages, mail,
messages, files) is checked for text that tries to instruct the bot
(`packages/adapters/src/privacy/injection-guard.ts`).

1. A pattern check picks sentences that address a bot or try to override its instructions. Most
   pages have none, so most results cost nothing more.
2. A small classifier on the server, prompt-injection-guard-small (int8 ONNX, Apache-2.0), judges
   those sentences. Each sentence is judged once per process.
3. When it flags one:
   - the result reaches the model with a warning naming the site or tool it came from;
   - until the task ends, sending, paying, deleting, posting, connector writes and anything on
     your own computer ask you first, in every approval mode, Never ask included; no allow rule
     or approval model passes them;
   - a `security.injection_detected` audit event records the tool and site, never the content.
4. Reading, searching and browsing carry on. If the model is missing or fails, results pass
   unchanged and the usual approval rules apply.

It misses injections phrased like ordinary text, so the approval rules stay the main defence.

## What the provider can still see

| What | Hidden? | Why |
|---|---|---|
| Details the rules match | Yes | Swapped for fakes |
| Client fingerprints (OS, runtime, SDK versions) | Yes | Headers stripped |
| Your account id (OpenRouter) | Yes | No longer sent |
| **The rest of the prompt text** | **No** | The model needs it to answer |
| **Details the rules and model miss** | **No** | On a test of Indian names and places in English and Hinglish, the models found about 9 in 10, typed normally or all in lowercase. They miss some short or unusual names, names that appear only in tool results, and details described in words. List those in `PRIVACY_KNOWN_NAMES` |
| **Which account pays** | **No** | The API key identifies the account |
| **Your IP address** | **No**, unless you use a relay | Set `HTTPS_PROXY` to a relay you run elsewhere |
| A conversation's requests belong together | No | A per-thread cache key and the run's consistent fakes link them, by design |
| Thinking text from earlier turns | Holds fakes only | Signed by the provider, so it is resent unchanged |

## Requests the guard does not cover

These send content to an outside service without passing `observedPiStream`:

| Path | `redact` | `strict` |
|---|---|---|
| Decision models (auto-review via OpenRouter or Typesafe) | Allowed, logged once | Request refused |
| Voice (except macOS and scripted voices) | Allowed, logged once | Provider refused |
| External memory providers | Allowed, logged once | Provider refused |
| Media generation | Allowed, logged once | Turned off at startup |
| Cloud agents | Allowed, logged once | Turned off at startup |
| Agent CLIs run as separate processes (ACP) | Allowed, logged once | Refused |
| Integrations, MCP servers, and the bot's own browser and shell | Not covered | Not covered |

The Claude Code provider does go through the guard, so its prompt is swapped before the CLI sees
it. The CLI still sends its own headers and telemetry.

## What stays on your machine

- **Encrypted at rest** (`CONTENT_ENCRYPTION=on`): chats, events, memory, files and vault items.
  Encryption is AES-256-GCM, with keys under `ENCRYPTION_KEY` or a key manager. See
  [content-encryption.md](./content-encryption.md).
- **Credentials:** stored encrypted (`SECRET_STORE=encrypted`).
- **Telemetry:** every sink is off unless configured. With the guard on, the API and worker log a
  warning at startup naming any telemetry, audit webhook or session recording that is switched
  on.
- **Not encrypted:** metadata such as names, timestamps and ids; anything listed as "planned" in
  `content-encryption.md`; and Pi session transcripts if `PI_SESSION_RECORDING=true`.

## Out of scope

- An attacker on the machine itself, or with the database and `ENCRYPTION_KEY`.
- A provider that works out who you are from what you write.
- Prompt injection, which the planned tool-call reviewer will address.
