import { SettingsGroup, SettingsListRow } from "../../components/settings/SettingsRows";
import type { SettingsNavItem } from "./settings-nav";

export type SettingsLink = Pick<SettingsNavItem, "label" | "icon"> & {
  id: string;
  onOpen: () => void;
};

/** Rows that open other pages, such as the pages under Advanced. */
export function SettingsLinks({ links }: { links: SettingsLink[] }) {
  if (!links.length) return null;
  return (
    <SettingsGroup>
      {links.map(({ id, label, icon: Icon, onOpen }) => (
        <SettingsListRow
          key={id}
          leading={<Icon className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />}
          label={label}
          labelTestId={`settings-link-${id}`}
          className="ps-4 pe-4 last:rounded-b-xl"
          onClick={onOpen}
        />
      ))}
    </SettingsGroup>
  );
}
