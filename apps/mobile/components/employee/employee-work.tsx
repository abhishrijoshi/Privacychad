import type { BotEmployment } from "@rakazo/contracts";
import {
  employeeActivityLabel,
  employeeActivityTime,
  employeeMakingPlan,
  employeePlanDetail,
  employeePlanInOrder,
  employeePlanLabel,
  employeeShowAll,
} from "@rakazo/i18n/employee";
import type { ReactNode } from "react";
import { useState } from "react";
import { openExternalUrl } from "../../lib/platform/open-url";
import { SettingsRow } from "../settings/settings-group";

const SHOWN = 5;

/** The plan of an employed agent and what its sessions did, for its owner to follow. */
export function EmployeeWork({ on }: { on: BotEmployment }) {
  // A server from before the plan sends neither.
  const plan = employeePlanInOrder(on.plan ?? []);
  const activity = on.activity ?? [];
  if (!plan.length && !activity.length)
    return on.state === "working" || on.state === "resting" ? (
      <SettingsRow title={employeePlanLabel()} detail={employeeMakingPlan()} />
    ) : null;
  return (
    <>
      <WorkRows label={employeePlanLabel()}>
        {plan.map(({ link, ...item }) => (
          <SettingsRow
            key={item.id}
            title={item.title}
            detail={employeePlanDetail(item)}
            dimmed={item.state === "done" || item.state === "dropped"}
            {...(link
              ? { chevron: "right" as const, onPress: () => void openExternalUrl(link) }
              : {})}
          />
        ))}
      </WorkRows>
      <WorkRows label={employeeActivityLabel()}>
        {activity.map(({ at, done }) => (
          <SettingsRow key={at} title={done} detail={employeeActivityTime(at)} />
        ))}
      </WorkRows>
    </>
  );
}

function WorkRows({ label, children }: { label: string; children: ReactNode[] }) {
  const [all, setAll] = useState(false);
  if (!children.length) return null;
  return (
    <>
      <SettingsRow title={label} prominent />
      {all ? children : children.slice(0, SHOWN)}
      {!all && children.length > SHOWN ? (
        <SettingsRow title={employeeShowAll(children.length)} tinted onPress={() => setAll(true)} />
      ) : null}
    </>
  );
}
