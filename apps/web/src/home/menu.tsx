import { Trans, useLingui } from "@lingui/react/macro";
import type { WorkspaceAppDescriptor, WorkspaceAppId } from "@rakazo/contracts";
import { workspaceAppLabel } from "@rakazo/i18n/workspace-apps";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@rakazo/ui-web";
import type { LucideIcon } from "lucide-react";
import {
  Building2,
  Calendar,
  Check,
  Globe,
  Mail,
  MessagesSquare,
  Monitor,
  Plus,
  Settings,
  SquareKanban,
  Sun,
  Table2,
} from "lucide-react";
import type { ReactNode } from "react";
import { Link, matchPath, useLocation } from "react-router-dom";
import { authClient } from "../lib/auth/auth";
import { useOrganizations } from "../lib/spaces/organizations";
import { useWorkspaceApps } from "../lib/use-lab";
import { useSwitchOrganization } from "../pages/shell/app-rail";
import { HOME_PATHS, useHomeNav } from "./home-nav";
import { onChatPage } from "./menu-paths";
import { useHomeData } from "./use-home-data";
import { useKeyboardOpen } from "./use-keyboard-open";

const APP_ICONS: Record<WorkspaceAppId, LucideIcon> = {
  mail: Mail,
  calendar: Calendar,
  board: SquareKanban,
  collections: Table2,
};

/** Enabled apps beyond the menu's own entries. Calendar is one of those already. */
function otherApps(apps: readonly WorkspaceAppDescriptor[]) {
  return apps.filter((app) => app.id !== "calendar");
}

/** The first letter of a name in a circle, the way the design shows the person. */
function PersonLetter({ name, className = "" }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`h-letter grid shrink-0 place-items-center rounded-full font-semibold text-(--h-ink) ${className}`}
    >
      {Array.from(name.trim())[0]?.toUpperCase() ?? ""}
    </span>
  );
}

function usePersonName(): string {
  const user = authClient.useSession().data?.user;
  return user?.name?.trim() || user?.email || "";
}

/** The Today design's own navigation: beside the page from the md breakpoint up, else a bottom bar. */
export function HomeMenu({ apps }: { apps: readonly WorkspaceAppDescriptor[] }) {
  const { t } = useLingui();
  const { pathname } = useLocation();
  const nav = useHomeNav();
  const name = usePersonName();
  const { needsYou } = useHomeData().tasks;
  const keyboardOpen = useKeyboardOpen();
  const at = (path: string) => matchPath({ path, end: false }, pathname) !== null;
  const chatOpen = onChatPage(pathname);
  const needsCount = needsYou.length;
  return (
    <nav
      aria-label={t`Main menu`}
      data-testid="home-menu"
      // The keyboard already takes half a phone's screen, and the bar would sit on top of it.
      data-keyboard-open={keyboardOpen || undefined}
      className="h-bar h-menu"
    >
      <button
        type="button"
        onClick={() => nav.openAddTask()}
        className="h-button h-button-strong shrink-0 text-body-lg font-semibold max-md:order-last max-md:min-h-[50px] max-[22rem]:gap-1 max-[22rem]:px-3 md:mb-3 md:min-h-[54px] md:flex-col md:gap-1 md:px-1 md:py-3 min-[68.75rem]:flex-row min-[68.75rem]:gap-[7px] min-[68.75rem]:py-1.5"
      >
        <Plus size={20} strokeWidth={2.4} aria-hidden="true" />
        <Trans>Add task</Trans>
      </button>
      <MenuLink
        to={HOME_PATHS.today}
        label={t`Today`}
        icon={<Sun size={21} strokeWidth={1.9} aria-hidden="true" />}
        current={at(HOME_PATHS.today)}
        count={needsCount}
      />
      <MenuLink
        // From an open chat, Chats stays on it: /app alone would pick another one.
        to={chatOpen ? pathname : HOME_PATHS.chats}
        label={t`Chats`}
        icon={<MessagesSquare size={21} strokeWidth={1.9} aria-hidden="true" />}
        current={chatOpen}
      />
      <MenuLink
        to={HOME_PATHS.screens}
        label={t`Screens`}
        icon={<Monitor size={21} strokeWidth={1.9} aria-hidden="true" />}
        current={at(HOME_PATHS.screens)}
      />
      <MenuLink
        to={HOME_PATHS.calendar}
        label={t`Calendar`}
        icon={<Calendar size={21} strokeWidth={1.9} aria-hidden="true" />}
        current={at(HOME_PATHS.calendar)}
        wideOnly
      />
      <MenuLink
        to={HOME_PATHS.browsers}
        label={t`All browsers`}
        icon={<Globe size={21} strokeWidth={1.9} aria-hidden="true" />}
        current={at(HOME_PATHS.browsers)}
        wideOnly
      />
      {otherApps(apps).map((app) => {
        const id = app.id as WorkspaceAppId;
        const Icon = APP_ICONS[id];
        return (
          <MenuLink
            key={app.id}
            to={app.webPath}
            label={workspaceAppLabel(id)}
            icon={<Icon size={21} strokeWidth={1.9} aria-hidden="true" />}
            current={at(app.webPath)}
            wideOnly
          />
        );
      })}
      <div className="min-h-3 flex-1 max-md:hidden" />
      <OrganizationMenu />
      <button
        type="button"
        onClick={() => nav.openSettings()}
        aria-label={name ? t`Settings, ${name}` : t`Settings`}
        className="h-menu-item w-full max-md:hidden"
      >
        <PersonLetter name={name} className="size-8 bg-(--h-card) text-body" />
        <span className="flex w-full min-w-0 flex-col">
          <span className="truncate text-body-lg font-medium text-(--h-ink) max-[68.74rem]:hidden">
            {name}
          </span>
          <span className="truncate text-body-sm">
            <Trans>Settings</Trans>
          </span>
        </span>
      </button>
    </nav>
  );
}

function MenuLink({
  to,
  label,
  icon,
  current,
  count = 0,
  wideOnly = false,
}: {
  to: string;
  label: string;
  icon: ReactNode;
  current: boolean;
  count?: number;
  /** The phone bar has room for three; the rest are behind the person's letter on Today. */
  wideOnly?: boolean;
}) {
  const { t } = useLingui();
  return (
    <Link
      to={to}
      aria-current={current ? "page" : undefined}
      aria-label={count > 0 ? t`${label}, ${count} waiting for you` : undefined}
      className={`h-menu-item font-medium ${wideOnly ? "max-md:hidden" : ""}`}
    >
      {icon}
      <span className="max-w-full text-body-sm max-md:truncate md:line-clamp-2 min-[68.75rem]:text-body-lg">
        {label}
      </span>
      {count > 0 ? (
        <span aria-hidden="true" className="h-count text-label font-semibold">
          {count}
        </span>
      ) : null}
    </Link>
  );
}

/** Someone in several organizations moves between them here; everyone else never sees it. */
function OrganizationMenu() {
  const { t } = useLingui();
  const { organizations, activeOrganizationId } = useOrganizations();
  if (organizations.length < 2) return null;
  const active = organizations.find((organization) => organization.id === activeOrganizationId);
  const unread = organizations.some(
    (organization) => organization.id !== activeOrganizationId && organization.hasUnread,
  );
  const activeName = active?.name ?? "";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={
          unread
            ? t`Switch organization, now ${activeName}. Another one has unread chats.`
            : t`Switch organization, now ${activeName}`
        }
        className="h-menu-item w-full max-md:hidden"
      >
        <Building2 size={21} strokeWidth={1.9} aria-hidden="true" />
        <span className="max-w-full truncate text-body-sm min-[68.75rem]:text-body-lg">
          {activeName}
        </span>
        {unread ? (
          <UnreadDot className="max-[68.74rem]:absolute max-[68.74rem]:end-5 max-[68.74rem]:top-1.5" />
        ) : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="min-w-56">
        <OrganizationItems />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function UnreadDot({ className = "" }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`ms-auto size-2 shrink-0 rounded-full bg-unread ${className}`}
    />
  );
}

function OrganizationItems() {
  const { organizations, activeOrganizationId } = useOrganizations();
  const switchTo = useSwitchOrganization();
  return organizations.map((organization) => {
    const current = organization.id === activeOrganizationId;
    return (
      <DropdownMenuItem
        key={organization.id}
        className="min-h-11 gap-2.5"
        onClick={current ? undefined : () => switchTo(organization)}
      >
        <Building2 strokeWidth={1.75} />
        <span className="min-w-0 truncate">{organization.name}</span>
        {current ? (
          <>
            <Check className="ms-auto" />
            <span className="sr-only">
              <Trans>Current</Trans>
            </span>
          </>
        ) : organization.hasUnread ? (
          <>
            <UnreadDot />
            <span className="sr-only">
              <Trans> (unread)</Trans>
            </span>
          </>
        ) : null}
      </DropdownMenuItem>
    );
  });
}

/** On phones, everything the bottom bar has no room for, behind the person's letter. */
export function PhoneMenu() {
  const { t } = useLingui();
  const nav = useHomeNav();
  const name = usePersonName();
  const apps = useWorkspaceApps();
  const { organizations } = useOrganizations();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={t`More, and settings`}
        className="grid size-11 place-items-center rounded-full"
      >
        <PersonLetter name={name} className="size-10 bg-(--h-quiet) text-body-lg" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-60">
        <PhoneMenuLink to={HOME_PATHS.calendar} icon={<Calendar strokeWidth={1.75} />}>
          <Trans>Calendar</Trans>
        </PhoneMenuLink>
        <PhoneMenuLink to={HOME_PATHS.browsers} icon={<Globe strokeWidth={1.75} />}>
          <Trans>All browsers</Trans>
        </PhoneMenuLink>
        {otherApps(apps).map((app) => {
          const id = app.id as WorkspaceAppId;
          const Icon = APP_ICONS[id];
          return (
            <PhoneMenuLink key={app.id} to={app.webPath} icon={<Icon strokeWidth={1.75} />}>
              {workspaceAppLabel(id)}
            </PhoneMenuLink>
          );
        })}
        <DropdownMenuItem className="min-h-11 gap-2.5" onClick={() => nav.openSettings()}>
          <Settings strokeWidth={1.75} />
          <Trans>Settings</Trans>
        </DropdownMenuItem>
        {organizations.length > 1 ? (
          <>
            <DropdownMenuSeparator />
            <OrganizationItems />
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function PhoneMenuLink({
  to,
  icon,
  children,
}: {
  to: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <DropdownMenuItem className="min-h-11 gap-2.5" render={<Link to={to} />}>
      {icon}
      {children}
    </DropdownMenuItem>
  );
}
