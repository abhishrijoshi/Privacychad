const DELETES = /^(?:rm|rmdir|unlink|shred|-delete)$/;
/** Inside a folder named tmp, without a way back out of it. */
const TEMPORARY = /(?:^|\/)tmp\/[^/]/;

/**
 * Whether a shell command deletes files outside a `tmp` folder. An employee works with nobody
 * watching, and its folders hold what its owner gave it. A literal check for honest mistakes: it
 * reads the words of the command, so a program that deletes by itself is not seen.
 */
export function deletesOwnFiles(command: string): boolean {
  return command.split(/&&|\|\||[;|\n]/).some((part) => {
    const words = part
      .replace(/\d?>{1,2}\s?(?:\/dev\/null|&\d)/g, " ")
      .split(/[\s"'`(){}]+/)
      .filter(Boolean);
    const names = words.map((word) => word.replace(/^\\/, "").split("/").at(-1) ?? "");
    if (names.some((name, index) => name === "git" && names.includes("clean", index))) return true;
    const at = names.findIndex((name) => DELETES.test(name));
    if (at < 0) return false;
    // `find <places> ... -delete` and `-exec rm` name the places first.
    const found = names.indexOf("find");
    const targets =
      found >= 0 && found < at
        ? words.slice(found + 1, at).filter((word, index, all) => {
            const option = all.findIndex((other) => /^[-!]/.test(other));
            return option < 0 || index < option;
          })
        : words.slice(at + 1).filter((word) => !word.startsWith("-"));
    return (
      targets.length === 0 ||
      targets.some((path) => !TEMPORARY.test(`${path}/.`) || path.includes("..") || /\$/.test(path))
    );
  });
}
