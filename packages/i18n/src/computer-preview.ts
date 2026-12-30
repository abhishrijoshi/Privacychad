import { i18n } from "@lingui/core";
import { plural, t } from "@lingui/core/macro";
import type { ComputerStatus } from "@rakazo/contracts";
import { formatFileSize } from "@rakazo/core";

export function computerPreviewPlaceholder(
  state: string | undefined,
  booting: boolean,
  wakeAction: "open" | "takeControl" = "open",
) {
  if (state === "booting" || booting) return t`Booting live desktop…`;
  if (state === "running") return t`Connecting to the screen…`;
  if (state === "suspended")
    return wakeAction === "takeControl"
      ? t`Computer is asleep. Take control to wake it.`
      : t`Computer is asleep. Open it to wake.`;
  if (state === "error") return t`Computer failed to boot`;
  return t`Computer is stopped`;
}

export function backupNotice(
  computer: Pick<ComputerStatus, "backupUnreadable" | "backupLimit"> | null | undefined,
) {
  if (computer?.backupUnreadable)
    return {
      summary: t`Backup skipped. Some workspace files couldn’t be read.`,
      start: t`Check file permissions before replacing this computer. Recent changes may be missing from the backup.`,
      prompt: t`Check which workspace files the backup cannot read. Report only file types and ownership, without showing private data. Suggest a safe fix. Ask before changing files, permissions or services.`,
    };
  const limit = computer?.backupLimit;
  if (!limit) return undefined;
  const { maximum, selected, unit } = limit;
  const excess = maximum !== undefined && selected !== undefined ? selected - maximum : 0;
  const archives = limit.groups?.find((group) => group.kind === "archives");
  const start =
    archives && excess > 0 && archives[unit] >= excess
      ? t`Start with old archives. Back them up elsewhere before removing them.`
      : t`Ask your bot to find files to move. Save a copy elsewhere first.`;
  if (unit === "files") {
    return {
      summary:
        excess > 0
          ? plural(excess, {
              one: "Backup skipped. Move at least # file out of the workspace.",
              other: "Backup skipped. Move at least # files out of the workspace.",
            })
          : t`Backup skipped. Too many files.`,
      start,
    };
  }
  const size = formatFileSize(excess, i18n.locale || "en", "minimum").replace(" ", "\u00a0");
  return {
    summary:
      excess > 0
        ? t`Backup skipped. Move at least ${size} out of the workspace.`
        : t`Backup skipped. Check for large files.`,
    start,
  };
}
