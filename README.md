# privacychad

A privacy-first, self-hosted AI bot platform. Bring your own model key (Claude, Grok, OpenRouter
and others), keep your data on your own machine, and stop handing your personal details to model
providers.

privacychad is a fork of **[Rakazo](https://github.com/elie222/rakazo)** by
[Elie Steinbock](https://github.com/elie222) and the Rakazo contributors. Rakazo provides the bots,
memory, routines, sandboxed computers and the web, desktop and mobile apps. privacychad adds a
privacy layer on top. See [Credits](#credits).

> **Status:** early. The privacy guard, the local detection models, the prompt-injection guard and
> the model router are built and covered by automated tests. Nothing here has been
> security-audited yet.

## The privacy promise, honestly

| | |
|---|---|
| **Hidden from the provider** | Personal details and secrets in your messages: emails, phone numbers, ID numbers, card numbers, API keys, passwords and the like, plus most people's names and neighbourhoods you type. Each is swapped for a realistic fake before the request leaves. |
| **Hidden from the provider** | Client fingerprints: SDK headers that reveal your OS, CPU and runtime versions, forwarding headers, the user agent, and the OpenRouter account id. |
| **Hidden from the provider** | The same details on web pages in a bot's screenshots: they are covered before the picture is taken, or the picture is not sent. Details inside images, and files you attach, are not covered. |
| **Kept local and encrypted** | Chats, memory, task prompts and stored credentials, encrypted at rest per Space (AES-256-GCM). |
| **No telemetry** | Analytics, Sentry, Axiom and OpenTelemetry are all off, and the server warns at startup if any is switched on. |
| **Not hidden** | The rest of your prompt text. The model has to read it to answer. Detection is not perfect, so an unusual name or place can slip through. |
| **Not hidden** | Anything a bot sends to a website or app for you. Tools get your real values so the work gets done; the guard hides them from the AI provider only. |
| **Not hidden** | The account behind your API key. The provider knows who pays. |
| **Not hidden yet** | Your IP address. A self-hosted relay is planned (Phase 6). Until then, set `HTTPS_PROXY` to a relay of your own. |

The full threat model, including which requests the guard does not cover yet, is in
[docs/privacy-threat-model.md](docs/privacy-threat-model.md).

## How it works

Every bot's model request in Rakazo passes through one place (`observedPiStream`). privacychad
puts a **privacy guard** there, so it covers every provider and every bot without patching
individual adapters:

```
your message ─► detect personal details and secrets
             ─► swap each for a consistent fake    alice@acme.com  →  arlo.fenwick1@example.com
             ─► strip fingerprint headers
             ─► provider (sees only the fakes)
             ◄─ reply streams back
             ◄─ fakes swapped back to your real values, even when split across chunks
             ◄─ tool calls get the real values (tools run locally); chat text never shows real secrets
```

- **Detection** (`packages/adapters/src/privacy/pii-detect.ts`) uses deterministic rules with
  checksums where they exist: Luhn for card numbers, mod-97 for IBANs, Verhoeff for Aadhaar
  numbers. It also checks key formats (Anthropic, OpenAI, OpenRouter, GitHub, AWS, Google, Slack,
  Stripe, Hugging Face, JWTs, PEM private keys) and entropy on values labelled as secrets.
  Secrets the run already knows are matched exactly, whatever their format.
- **Local models** (`PRIVACY_MODEL=on`) find the names, neighbourhoods and streets that rules miss
  in what you write, including text typed all in lowercase. They run on your server's CPU, so
  nothing is sent out to be checked. Countries, big cities and famous landmarks stay readable.
- **Fakes** come from reserved or invalid ranges where they exist: `example.com` emails,
  `555-01xx` phone numbers, documentation IP ranges, test card numbers. They keep the real value's
  shape, and the real value comes back even when the AI retypes the fake with other spacing,
  capitals or date format. A tool call that still holds part of a fake is stopped. Within one chat,
  a value always gets the same fake, so the conversation stays coherent and prompt caching keeps
  working; another chat gets unrelated fakes.
- **The swap table** lives only in memory. It is never written to disk or logs, and it expires
  with the run.
- **Modes:** `PRIVACY_GUARD=redact` is the default and swaps values, then restores them.
  `strict` never restores secrets and switches off the paths the guard does not cover.
  `off` turns the guard off.

## What we built so far (Phase 1)

When we looked at Rakazo, most of the original Phase 1 list was already there: encryption at
rest, encrypted credential storage, the CLI, proxy support and telemetry that is off by default.
So Phase 1 became the missing piece, the privacy guard:

- **Detection of personal details and secrets**, covering contact details, identity documents
  (including Indian Aadhaar, PAN, vehicle and bank formats), financial data, device and location
  data, names you list in `PRIVACY_KNOWN_NAMES`, and API keys, tokens and passwords.
- **Swapping to fakes and restoring real values**, across system prompts, messages, tool results
  and tool-call arguments, with streamed replies restored on the fly.
- **Fingerprint stripping** on every provider request.
- **An egress audit log.** Every model request records a `model.request` audit event: provider,
  host, model, how many details of each kind were swapped, and how many headers were stripped.
  The event holds no content.
- **Guarding the remaining paths.** Requests that skip the guard (decision models, voice, media,
  external memory, cloud agents, ACP agents) log a warning in `redact` mode and are refused in
  `strict` mode.
- **A privacy preset**, [`infra/privacy/.env.privacy`](infra/privacy/.env.privacy), with
  encryption on, telemetry off, session recording off and breached-password lookups off.
- **A startup warning** when any telemetry sink is configured while the guard is on.
- **A threat-model document**, [docs/privacy-threat-model.md](docs/privacy-threat-model.md).
- **Seeing what was hidden:**
  - `PRIVACY_SHOW_SWAPS=true` prints each request's swaps to the server terminal with real values
    masked (`al••••••om → arlo.fenwick1@example.com`). This output never reaches logs or
    telemetry.
  - **Settings → Labs → Privacy activity** turns on a page listing your recent model requests and
    what each one hid. Rows are encrypted, only you can read them (Postgres row-level security),
    and they are deleted after 7 days. Nothing is stored while the lab is off.
- **Tests:** offline unit tests for detection, swapping, stream restoring, header stripping and
  activity recording, plus an end-to-end test of a model call through a fake provider. The test
  checks that no real email, phone, PAN or token leaves and that the reply comes back with the
  real values.

## Added since Phase 1

- **Local name and place detection** (`PRIVACY_MODEL=on`): two small models on your server, as
  described above. If they are missing or fail, the rules still run.
- **Prompt-injection guard** (`PRIVACY_INJECTION_GUARD=on`): pages, mail and messages a bot reads
  are checked for text that tries to give the bot instructions, by a pattern filter and a small
  local model. When some is found:
  - the bot is warned not to follow it;
  - until the task ends, sending, paying, deleting, posting and anything on your own computer ask
    you first, even in "Never ask" mode;
  - an audit event records the tool and site, never the content.

  It misses attacks worded like ordinary text, so keep the approval rules on as the main defence.
- **Model for tool steps** (optional, in Settings → Advanced → AI models): a cheaper model takes the steps in
  the middle of a task, while your main model takes the first step and writes every reply. Leave
  it empty to use your main model throughout.

## Roadmap

| Phase | Plan | Status |
|---|---|---|
| 1 | Privacy guard: detection, swapping, header stripping, egress audit, threat model | **Done** |
| 2 | Encrypted memory and RAG over it | Mostly provided by Rakazo; review and harden |
| 3 | Sandboxed tools | Provided by Rakazo |
| 4 | Model router (a cheap model for tools, a strong model for reasoning) | **Done** |
| 5 | Local detection models for the fuzzy cases rules miss | **Done** |
| 6 | Self-hosted relay to hide your IP; DNS-over-HTTPS | Planned |
| 7 | Kill switch that wipes the encrypted store and revokes keys | Planned |
| 8 | Prompt-injection defence | **Guard done**; a local reviewer that checks each tool call is planned |

Also planned: put the guard on the paths it does not cover yet (voice, media, external memory,
decision models), and add anomaly alerts on outbound traffic.

## Running it

You need Node.js 24.24.0 or newer in the 24.x line, or Node.js 26.15.1 or newer (Node.js 25.x is
not supported), pnpm 12 (through corepack) and Docker.

```bash
pnpm install
cp .env.example .env
# Merge infra/privacy/.env.privacy into .env, then fill in the required secrets
# (BETTER_AUTH_SECRET, ENCRYPTION_KEY, SCREEN_PROXY_SECRET, SANDBOX_SUPERVISOR_TOKEN, ...),
# each an independent value. Generate each with: openssl rand -hex 32
# Clear DATABASE_URL so `pnpm dev` starts its own Postgres in Docker.
pnpm dev
```

The local models are included in the production Docker image. For local development, download them
once (about 460 MB), then set `PRIVACY_MODEL_PATH` in `.env` to the full path of the folder it
prints (a relative path will not be found):

```bash
node scripts/privacy-model.mjs
```

Open http://127.0.0.1:5173, connect a model under Settings → Advanced → AI models, and create a bot.

If it runs on a remote server, reach it through an SSH tunnel rather than exposing it on your
network:

```bash
ssh -N -L 5173:127.0.0.1:5173 -L 3100:127.0.0.1:3100 you@your-server
```

Back up `ENCRYPTION_KEY`. Without it, your encrypted chats and credentials can't be read.

For everything else (desktop and mobile apps, routines, computers, messaging apps, deployment), see
the original [Rakazo README](README.rakazo.md).

The web app, server messages, emails and translations say "privacychad". Internal names are
unchanged: `@rakazo/*` packages, `RAKAZO_*` settings, database names and the desktop app.

## Credits

privacychad is built on **[Rakazo](https://github.com/elie222/rakazo)**, created by
**[Elie Steinbock](https://github.com/elie222)** (also the creator of Inbox Zero) and developed by
the Rakazo contributors. The agent runtime, sandboxes, memory, encryption at rest and every app
surface are their work. privacychad only adds the privacy layer described above. If you find this
useful, go star Rakazo.

Rakazo itself includes third-party code credited in [NOTICE](NOTICE).

News search by [GDELT](https://www.gdeltproject.org/), or by Google News when the server is set to use it.

## License

[Apache License 2.0](LICENSE), the same as Rakazo. The original copyright notices are kept, and
[NOTICE](NOTICE) records that this is a modified version.
