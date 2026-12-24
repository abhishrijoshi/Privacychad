import { useLingui } from "@lingui/react/macro";
import {
  Brain,
  Building2,
  CloudDownload,
  Code,
  Cpu,
  CreditCard,
  FlaskConical,
  Gauge,
  Globe,
  IdCard,
  KeyRound,
  Layers,
  MessageCircle,
  Monitor,
  MousePointer2,
  Palette,
  Plug,
  ShieldCheck,
  ShieldEllipsis,
  SlidersHorizontal,
  UserRound,
  Volume2,
  Wallet,
} from "lucide-react";
import type { ComponentType } from "react";
import { desktopBridge } from "../../lib/platform/desktop";
import { useDesktopPhoneAccess } from "../../lib/platform/use-desktop-phone-access";
import type { SettingsSection } from "../shell/shell-overlay-url";

export type SettingsNavItem = {
  id: SettingsSection;
  /** The page this one opens from. The menu lists only pages without one. */
  parent?: SettingsSection;
  label: string;
  icon: ComponentType<{ className?: string; strokeWidth?: number }>;
  /** One line under the page title, only where the name alone does not say what the page is for. */
  description?: string;
  keywords?: string[];
};

/** The settings pages this deployment offers, in menu order; a Space's own page opens from Spaces. */
export function useSettingsNavItems(available: {
  messaging: boolean;
  wallet: boolean;
  computer: boolean;
  billing: boolean;
  updates: boolean;
  labs: boolean;
  privacyActivity: boolean;
}) {
  const { t } = useLingui();
  const { phoneAccess } = useDesktopPhoneAccess();
  const desktop = desktopBridge();
  const live = desktop?.platform === "darwin" || desktop?.platform === "win32";
  const navItems: SettingsNavItem[] = [
    // The menu is what most people change. Anything technical opens from Advanced.
    { id: "account", label: t`Account`, icon: UserRound, keywords: [t`Name`, t`Email`] },
    { id: "general", label: t`Look and chat`, icon: Palette, keywords: [t`General`] },
    {
      id: "voice",
      parent: "general",
      label: t`Voice`,
      icon: Volume2,
      description: t`Calls, dictation, and replies read aloud.`,
    },
    {
      id: "confirmations",
      label: t`Privacy and approvals`,
      icon: ShieldCheck,
      keywords: [t`Approvals`],
      description: t`When bots check with you before acting.`,
    },
    ...(available.privacyActivity
      ? [
          {
            id: "privacy" as const,
            parent: "confirmations" as const,
            label: t`Privacy activity`,
            icon: ShieldEllipsis,
            description: t`What each model request hid from its provider, for the last 7 days.`,
          },
        ]
      : []),
    { id: "apps", label: t`Apps and logins`, icon: Plug },
    ...(available.messaging
      ? [
          {
            id: "messaging" as const,
            parent: "apps" as const,
            label: t`Messaging`,
            icon: MessageCircle,
            description: t`Chat with your bots from other apps.`,
          },
        ]
      : []),
    {
      id: "details",
      parent: "apps",
      label: t`My details`,
      icon: IdCard,
      keywords: [t`Address`, t`Phone`, t`Full name`],
      description: t`Your bots fill these into forms without seeing them.`,
    },
    {
      id: "vault",
      parent: "apps",
      label: t`Vault`,
      icon: KeyRound,
      description: t`Logins and keys your bots can use.`,
    },
    {
      id: "memory",
      label: t`Memory`,
      icon: Brain,
      description: t`What your bots remember between chats.`,
    },
    { id: "usage", label: t`Plan and usage`, icon: Gauge, keywords: [t`Usage`] },
    ...(available.billing
      ? [
          {
            id: "billing" as const,
            parent: "usage" as const,
            label: t`Billing`,
            icon: CreditCard,
          },
        ]
      : []),
    ...(available.wallet
      ? [
          {
            id: "wallet" as const,
            parent: "usage" as const,
            label: t`Wallet`,
            icon: Wallet,
            description: t`Where your bots pay from.`,
          },
        ]
      : []),
    ...(available.labs ? [{ id: "labs" as const, label: t`Labs`, icon: FlaskConical }] : []),
    { id: "advanced", label: t`Advanced`, icon: SlidersHorizontal },
    {
      id: "models",
      parent: "advanced",
      label: t`AI models`,
      icon: Cpu,
      keywords: [t`Models`, t`Providers`, t`Connections`, t`API key`],
      description: t`Which LLMs your bots use.`,
    },
    ...(available.computer || phoneAccess
      ? [
          {
            id: "computer" as const,
            parent: "advanced" as const,
            label: phoneAccess ? t`Computers & phones` : t`Computers`,
            keywords: phoneAccess ? [t`Pair phone`, t`Phone access`] : undefined,
            icon: Monitor,
          },
        ]
      : []),
    ...(desktop?.pointAskSettings
      ? [
          {
            id: "live" as const,
            parent: "advanced" as const,
            label: live ? t`Live control` : t`Point and Ask`,
            icon: MousePointer2,
            keywords: [t`Point and Ask`, t`Point Ask`, t`Keyboard shortcut`, t`Menu bar`, t`Tray`],
            description: live
              ? t`Control apps by voice with Live, or select part of the screen with Point and Ask.`
              : undefined,
          },
        ]
      : []),
    {
      id: "network",
      parent: "advanced",
      label: t`Network access`,
      icon: Globe,
      keywords: [t`Allowed sites`, t`Internet`, t`Proxy`],
      description: t`Which sites the code your bots run can reach.`,
    },
    {
      id: "spaces",
      parent: "advanced",
      label: t`Spaces`,
      icon: Layers,
      description: t`Spaces keep work apart. Bots, chats, memory and computers never cross between them.`,
    },
    { id: "organization", parent: "advanced", label: t`Organization`, icon: Building2 },
    {
      id: "developer",
      parent: "advanced",
      label: t`API keys`,
      icon: Code,
      keywords: [t`MCP clients`],
    },
    ...(available.updates
      ? [
          {
            id: "updates" as const,
            parent: "advanced" as const,
            label: t`Updates`,
            icon: CloudDownload,
          },
        ]
      : []),
  ];
  return { navItems, hasPhoneAccess: Boolean(phoneAccess) };
}

/** The page `section` opens from; none for a page in the menu. */
export function settingsParent(items: SettingsNavItem[], section: SettingsSection) {
  return section === "space" ? "spaces" : items.find((item) => item.id === section)?.parent;
}

/** The menu row a page belongs to. */
export function settingsMenuPage(items: SettingsNavItem[], section: SettingsSection) {
  let page = section;
  for (let up = settingsParent(items, page); up; up = settingsParent(items, page)) page = up;
  return page;
}
