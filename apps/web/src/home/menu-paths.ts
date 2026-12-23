import { WORKSPACE_APPS } from "@rakazo/contracts";
import { matchPath } from "react-router-dom";
import { HOME_PATHS } from "./home-nav";

const OTHER_PAGES = [
  HOME_PATHS.today,
  HOME_PATHS.screens,
  HOME_PATHS.calendar,
  HOME_PATHS.browsers,
  "/app/artifacts",
  ...WORKSPACE_APPS.map((app) => app.webPath),
];

/** Whether the chat shell is what this address shows, rather than one of the pages beside it. */
export function onChatPage(pathname: string): boolean {
  if (OTHER_PAGES.some((path) => matchPath({ path, end: false }, pathname))) return false;
  return ["/app", "/app/:botId", "/app/g/:groupId"].some((path) => matchPath(path, pathname));
}
