# Employee mode

Employee mode gives one agent a goal that it works on by itself. Only the agent's owner can turn it on, in the app: open the agent, turn on **Employee mode**, write the goal and accept the warning. The warning is shown each time. An agent, an API key or a connected app can never turn it on or change the goal.

## What it does

- **Work sessions.** Each one picks a useful next step, does it, and leaves a note for the next. A new session starts 5 minutes after the last one ends. It rests up to 3 hours when nothing useful can be done, and slows down by itself after 3 sessions without progress. A session that never ends properly is followed by another within the hour.
- **Updates.** Something important is posted in its chat at once. Everything else waits for one summary, due from 8:00 in your time zone. When it needs your answer, the question appears like any other and its next sessions go on without it, until 3 questions wait.
- **A review every 6 hours.** It reads its own notes and may change its memory, skills, routines and instructions, then says in one line what it changed. A review has no web, email, files, apps or computer. If you edit the instructions while one runs, your text stays. Older instructions can be restored in the agent's settings.

## What still asks

- Payments, deletes and commands on your server, every time, even when approvals are set to **Never ask**.
- Emails, messages and posts through connected apps after the first 25 in 24 hours. What it types into a website with its own browser is not counted.
- Everything else that usually asks, once a page, email or file it read tried to give it orders. This lasts for that session.
- Changes that outlast the session, such as a new routine, when it makes them after reading outside content. It leaves those to its next review.

Block rules always refuse. It may keep 10 routines of its own, at most every 15 minutes each.

## Turning it off

**Pause** stops the current session and the routines it made, and **Resume** takes both up again. Turning it off ends the session at once and keeps the routines it made, switched off, as your own.

It pauses by itself after 5 sessions in a row fail for the same reason, or when your model sign-in expires. When your model account runs out of credit, it waits longer and longer between tries, up to a day.

It is refused to guests, where the organization asks for approvals, and on an agent whose chat someone else has written in. If an agent changes owner, it stops. It is not copied with a template, an export or a duplicated agent.

## Cost

Nonstop work can mean well over 100 sessions a day, all on your own model account. Start with one agent, look at **Usage** after the first day, and set a spending limit with your AI provider.
