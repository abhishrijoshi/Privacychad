# Let agents use your server

Agents normally work inside a sandbox and cannot touch the server the app runs on. On a Linux
server you own, you can let agents you choose run commands on the server itself, for example to
check services, read logs or manage containers. They keep their sandbox and its browser, and get one
extra tool.

> **This is not a sandbox.** An allowed agent can read, change or delete anything the Linux account
> that installs the connector can, including this app's data and passwords. If that account can use
> Docker or `sudo`, that is the whole server. A web page or file could trick an agent into doing
> harm. Only allow agents you trust, and keep backups.

## Set up

You need a Docker Compose install, systemd, and an account that is a
[server admin](self-host-accounts.md).

1. Sign in to the server as the Linux account agents should use, not as root. The installer needs
   Docker, so this is an account that can use Docker, which in effect means the whole server.
2. From the folder that holds your `.env`, install the connector from the app image you run:

   ```sh
   infra/compose/server-access.sh install \
     "$(docker inspect --format '{{.Image}}' "$(docker compose --env-file .env -f infra/compose/docker-compose.yml ps -q worker)")"
   ```

   It keeps its files, and a token only the app gets, in `~/.local/share/rakazo-server-access`.

3. Start the app with the connector's settings and the extra file:

   ```sh
   docker compose --env-file .env --env-file ~/.local/share/rakazo-server-access/compose.env \
     -f infra/compose/docker-compose.yml -f infra/compose/docker-compose.server-access.yml up -d
   ```

   Use both extra options every time you start or update the app. Without them it runs without this
   feature. If you start from another Compose file, name that one instead; the script and the extra
   file are in the source repository.

4. Open **Settings → Labs** and turn on **Server access**.
5. Open the settings of each agent you want to allow and turn on **Use my server**.

After an upgrade, run step 2 again so the connector matches the app.

## When an agent can use it

- Only while nobody else can use or change the agent. In a Space with other people, set the agent's
  access to only you. Nobody else may be an owner of that Space. As soon as someone else can reach the
  agent its switch turns off, and stays off until you turn it on again. Check its instructions first
  if others could edit them.
- Only in what its owner types to it in the app, and in tasks the owner wrote. A task stops counting
  once another person or agent edits or reassigns it, or comments on it. Tasks from before you
  updated to this version do not count.
- Never in routines, webhooks, groups, chat apps, calls, meetings, messages sent with an API key,
  helpers or other agents' messages.
- In **Ask** and **Auto**, the first command waits for you. Pressing **Allow for this agent** covers that agent's later
  commands until you turn its switch off. In **Never ask**, commands run without asking.
- With `PRIVACY_INJECTION_GUARD=on`, when the app notices that something the agent read tried to
  instruct it, the next command waits for you in every mode. The guard can miss things.
- Turning off the agent's switch refuses its next command. Turning off the Labs feature turns off the
  switch of every agent you own. A command already
  running continues until it ends or you stop the agent, and nothing it already did is undone.
- A copied, shared or imported agent always starts with the switch off.

Command output goes to the AI provider like anything else the agent reads, through the privacy guard
when it is on.

An agent still reads its chat's earlier messages. If webhooks, chat apps or API keys write to an
agent, use another one for the server.

## How it connects

The connector runs as a systemd user service and listens on a unix socket, not a network port. Only
the worker container is given the socket and its token. The API, which takes requests from outside,
gets neither, and neither do agents' sandboxes. Commands cannot use `sudo`.

Do not mount your home folder into agents' computers, which would hand them the socket and token.

If people can reach the app from the internet, whoever signs in as you can still allow an agent and
have it act. Keep sign-ups off, use a strong password of its own, and put a login such as a VPN or
Cloudflare Access in front.

## Check or remove

```sh
infra/compose/server-access.sh status
infra/compose/server-access.sh uninstall
```

After removing it, start the app without the two extra options.
