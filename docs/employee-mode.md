# Employee mode

Employee mode gives one agent a goal that it works on by itself. Only the agent's owner can turn it on, in the app: open the agent, turn on **Employee mode**, write the goal and accept the warning. The warning is shown each time. An agent, an API key or a connected app can never turn it on or change the goal.

## What it does

- **A plan first.** The first session looks at the product, the accounts it is signed in to, its routines and files, and past results. Then it writes 8 to 15 pieces of work with targets, across clearly different ways to the goal, and sends you the plan in its chat.
- **Work sessions.** Each one works through several pieces for up to about 45 minutes and leaves a note for the next, which starts an hour later. None starts between 11 PM and 7 AM in your time zone, except the very first one when you turn it on at night. A session that wants to stop early while the plan has open work is sent back once; one with nothing useful left to do ends.
- **Nonstop.** Turn on **Work nonstop**, when you turn Employee mode on or later, to have it work day and night with 5 minutes between sessions. It then rests longer, up to an hour, only when every piece waits for a time or for you, or after 3 sessions without progress, and always looks for more work. This uses much more of your AI account.
- **Your routines.** Right after the plan, and at each later review, it may change, pause or replace the agent's existing routines so that they serve the goal. The originals are kept.
- **Updates.** The agent's panel shows the plan, what came of each piece, and what each session did. A real result, a problem or a decision for you is posted in its chat at once. Everything else waits for one summary, due from 8:00 in your time zone. When it needs your answer, the question appears like any other and its next sessions go on without it, until 3 questions wait.
- **A review every 6 hours**, by day only unless it works nonstop. It compares results with targets and may change its plan, memory, skills, routines and instructions, then tells you what it changed. A review has no web, email, files, apps or computer. If you edit the instructions while one runs, your text stays. Older instructions can be restored in the agent's settings.

## Limits per site

The agent is told to keep the daily limits you gave it for each site, to use new places before doing more in old ones, to use one account per site, and to skip places that forbid promotion. A review may raise one site's limit by up to a fifth a week after 7 days without a warning, never above one and a half times yours, and tells you. Call a limit fixed in the agent's instructions to rule that out. The app cannot count what is typed into a website, so these limits depend on the model following them.

## What still asks

- Payments, deletes and commands on your server, every time, even when approvals are set to **Never ask**. Before you are asked about a delete on a website, the agent is told once per session to look for another way. On its own computer it may delete files only inside folders named `tmp`; other delete commands are refused.
- Paid ads, as any other payment.
- Emails, messages and posts through connected apps after the first 25 in 24 hours. What it types into a website with its own browser is not counted.
- Changes that outlast the session, such as a new routine, when it makes them after reading outside content. It leaves those to its next review.

Once a page or email it read tried to give it orders, its emails, messages through connected apps and fetches of new sites are skipped, not asked about, until that session ends, and it goes on with other work. It can still post on websites with its own browser. Its own Markdown notes do not count, because they hold its rules, so bad text it once copied into them is not caught again.

Block rules always refuse. It may keep 10 routines of its own, at most every 15 minutes each.

## Turning it off

**Pause** stops the current session, the routines it made and those of yours it changed, and **Resume** takes both up again. Turning it off ends the session at once, puts your own routines back as they were, and keeps the routines it made, switched off, as your own. A routine you edited after the agent did stays as you left it.

It pauses by itself after 5 sessions in a row fail for the same reason, or when your model sign-in expires. When your model account runs out of credit, it waits longer and longer between tries, up to a day.

It is refused to guests, where the organization asks for approvals, and on an agent whose chat someone else has written in. If an agent changes owner, it stops. It is not copied with a template, an export or a duplicated agent.

## Cost

Sessions run through the day, or day and night when set to nonstop, all on your own model account. Routines the agent makes for itself run at the times it gave them, so look at those too. Start with one agent, look at **Usage** after the first day, and set a spending limit with your AI provider.
