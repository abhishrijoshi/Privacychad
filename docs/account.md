# Account and billing

Manage your sign-in, preferences, data and plan.

Open **Settings** from the account menu (your avatar at the bottom of the sidebar).

## Preferences

**Settings → Look and chat** holds **Appearance** (light, dark or system), **Sidebar density**,
**Language**, **Timezone** and how chats behave. Routines run on your timezone.

- **Send with Enter**: on by default on desktop, off on touch devices.
- **Stream replies**: show replies as they're written. On unless you turn it off.
- **Show tool activity and thinking**: list the tools a bot used under its reply and show collapsed live thinking while it works. Off by default.

**Settings → Privacy and approvals** holds **Load web images automatically**, which shows images from
outside sites in chat, beside [approvals](./approvals.md).

When you open an outside link from a chat, Rakazo asks first. Choose **Always open** for a site you
trust; those sites are listed under **Trusted sites**, where you can remove them.

## Sign-in and security

Under **Settings → Account → Security** you can **Change password** and **Add passkey** to sign in with your device
instead of a password. Some actions, such as exporting data, ask you to confirm it's you first.

You can stay signed in to multiple accounts at once (up to 10 on web and desktop) and switch
between accounts and saved servers from the account menu on web and desktop, or from the inbox
title menu and Settings on mobile.

## Credentials

**Settings → Apps and logins → Vault** lists the API keys and website logins your bots can use. Protected values
show only after you confirm it's you.
You can add one, replace its value, or remove it. See [Reusable credentials](./bot-secrets.md).

## Organizations

Keep work and personal use apart, each with its own bots and billing. The account menu names the
organization you're in; open it to switch to another or choose **New organization** (on mobile, the
**Organization** row under **Settings → Advanced**). Rename or delete the current one in
**Settings → Advanced → Organization**; deleting one cancels its plan and removes its bots and data.

To bring your team in, open **Members** there (on mobile, the **Organization** row under
**Settings → Advanced**, then **Organization settings**), enter an email and choose **Invite**. Each person
gets a private space of their own; [share a space](./spaces.md#share-a-space) to work together.
The owner and admins invite people, change roles and remove members.

## Usage

On web and desktop, **Settings → Plan and usage** shows runs, tokens and cost by model, along with
remaining allowance and reset times for connected ChatGPT and Claude subscriptions (with a refresh
button per connection). In a bot chat on mobile, type `/` at the start of a draft and choose
**Settings: Usage** to open it.

## Your data

In **Settings → Account**:

- **Export data** downloads a zip of your account: every space's chats, files and bot workspaces,
  including your private per-member chats and memory in shared spaces.
- **Import data** loads an export, for example to move between rakazo.com and your own server
  (private per-member chats are restored for bots you created).
- **Import an agent** brings in an OpenClaw, Hermes, ChatGPT, Grok Bot or Rakazo `.zip` export. See
  [Import an agent](./import-an-agent.md).
- **Delete account** emails you a code, then permanently deletes your account and data.

## Billing on rakazo.com

rakazo.com is free to try; the sidebar shows when your free period ends. To keep going, choose a
plan:

- **Use my subscription or API key**: connect a supported [model subscription](./model-subscriptions.md)
  or [model provider](./models.md) key. Your provider's allowance and billing apply.
- **Use Rakazo credits**: model usage is paid from **Monthly credits** included in the plan. Choose
  **Add credits** for more. Monthly credits expire at renewal; credits you add don't.

Both plans come in monthly or yearly, and include monthly hours on your bots' computers.
**Settings → Plan and usage → Billing** shows your plan, when it renews and the computer hours left. Choose
**Manage** to change it. See [pricing](https://rakazo.com/pricing) for current plans.

Cloud computers start at Standard size. On plans that offer larger sizes, choose **Computer size**
in **Settings → Advanced → Computers** to size all your bots' computers, in every Space. A Space's own settings
page can set a different size for that Space; the organization owner makes that choice. Each
computer changes size the next time it starts, and never above what its plan allows. Large uses
twice the allowance per hour, and
Extra large uses four times as much. Where computer sizes are available, **Billing** shows the
hours left and usage by computer in Standard hours.

**Invite friends** in the account menu gives you a link. You get a free month for each friend who
starts a trial.

> [!NOTE]
> A self-hosted server has no billing. See [Self-hosting](./self-host.md).
