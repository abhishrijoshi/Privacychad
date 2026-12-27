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
import { Button, SectionHeading } from "@rakazo/ui-web";
import type { ReactNode } from "react";
import { useState } from "react";

const SHOWN = 5;

/** The plan of an employed agent and what its sessions did, for its owner to follow. */
export function EmployeeWork({ on }: { on: BotEmployment }) {
  if (!on.plan.length && !on.activity.length)
    return on.state === "working" || on.state === "resting" ? (
      <p className="mt-3">{employeeMakingPlan()}</p>
    ) : null;
  return (
    <>
      <WorkList label={employeePlanLabel()}>
        {employeePlanInOrder(on.plan).map((item) => {
          const over = item.state === "done" || item.state === "dropped";
          return (
            <li key={item.id}>
              <p
                dir="auto"
                className={`wrap-anywhere ${over ? "text-muted-foreground" : "text-foreground"}`}
              >
                {item.link ? (
                  <a
                    href={item.link}
                    target="_blank"
                    rel="noreferrer"
                    className="underline underline-offset-2"
                  >
                    {item.title}
                  </a>
                ) : (
                  item.title
                )}
              </p>
              <p dir="auto" className="wrap-anywhere">
                {employeePlanDetail(item)}
              </p>
            </li>
          );
        })}
      </WorkList>
      <WorkList label={employeeActivityLabel()}>
        {on.activity.map(({ at, done }) => (
          <li key={at}>
            <p dir="auto" className="wrap-anywhere text-foreground">
              {done}
            </p>
            <p className="tabular-nums">{employeeActivityTime(at)}</p>
          </li>
        ))}
      </WorkList>
    </>
  );
}

function WorkList({ label, children }: { label: string; children: ReactNode[] }) {
  const [all, setAll] = useState(false);
  if (!children.length) return null;
  return (
    <section className="mt-4">
      <SectionHeading as="h4" variant="label">
        {label}
      </SectionHeading>
      <ul className="mt-1.5 flex flex-col gap-2">{all ? children : children.slice(0, SHOWN)}</ul>
      {!all && children.length > SHOWN ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="mt-1.5 -ms-2"
          onClick={() => setAll(true)}
        >
          {employeeShowAll(children.length)}
        </Button>
      ) : null}
    </section>
  );
}
