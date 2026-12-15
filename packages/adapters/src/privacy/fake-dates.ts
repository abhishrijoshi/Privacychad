/** Birth dates: a fake written the way the real one was, and swapped back from other formats. */
interface DateParts {
  day: number;
  month: number;
  year: number;
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const two = (value: number) => String(value).padStart(2, "0");
const ordinal = (day: number) =>
  `${day}${day % 10 === 1 && day !== 11 ? "st" : day % 10 === 2 && day !== 12 ? "nd" : day % 10 === 3 && day !== 13 ? "rd" : "th"}`;

interface DateFormat {
  /** Which number comes first; only `dmy` is safe when day and month could be swapped. */
  order: "dmy" | "mdy" | "named";
  write: (date: DateParts) => string;
}

const FORMATS: DateFormat[] = [];
const YEARS = [(year: number) => String(year), (year: number) => two(year % 100)];
for (const year of YEARS) {
  for (const separator of ["/", "-", ".", " "]) {
    for (const part of [two, String]) {
      FORMATS.push({
        order: "dmy",
        write: (date) => [part(date.day), part(date.month), year(date.year)].join(separator),
      });
      FORMATS.push({
        order: "mdy",
        write: (date) => [part(date.month), part(date.day), year(date.year)].join(separator),
      });
    }
  }
  for (const name of [(text: string) => text, (text: string) => text.slice(0, 3)]) {
    const month = (date: DateParts) => name(MONTHS[date.month - 1]!);
    for (const day of [String, two, ordinal]) {
      for (const comma of ["", ","]) {
        FORMATS.push({
          order: "named",
          write: (date) => `${day(date.day)} ${month(date)}${comma} ${year(date.year)}`,
        });
        FORMATS.push({
          order: "named",
          write: (date) => `${month(date)} ${day(date.day)}${comma} ${year(date.year)}`,
        });
      }
    }
    for (const separator of ["", "-", "/"])
      FORMATS.push({
        order: "named",
        write: (date) => [two(date.day), month(date), year(date.year)].join(separator),
      });
  }
}
for (const separator of ["-", "/", ".", ""])
  FORMATS.push({
    order: "named",
    write: (date) => [date.year, two(date.month), two(date.day)].join(separator),
  });
FORMATS.push({
  order: "dmy",
  write: (date) => `${two(date.day)}${two(date.month)}${date.year}`,
});

const fullYear = (text: string) => {
  const year = Number(text);
  return text.length > 2 ? year : year > 25 ? 1900 + year : 2000 + year;
};

function parse(text: string): (DateParts & { ambiguous: boolean }) | null {
  const trimmed = text.trim();
  const iso = /^(\d{4})\D(\d{1,2})\D(\d{1,2})$/.exec(trimmed);
  if (iso)
    return { year: Number(iso[1]), month: Number(iso[2]), day: Number(iso[3]), ambiguous: false };
  const numeric = /^(\d{1,2})\D(\d{1,2})\D(\d{2,4})$/.exec(trimmed);
  if (numeric) {
    const first = Number(numeric[1]);
    const second = Number(numeric[2]);
    const year = fullYear(numeric[3]!);
    if (second > 12) return { day: second, month: first, year, ambiguous: false };
    return { day: first, month: second, year, ambiguous: first <= 12 && first !== second };
  }
  const named =
    /^(\d{1,2})\s+([A-Za-z]{3,9}),?\s+(\d{4})$/.exec(trimmed) ??
    /^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/.exec(trimmed);
  if (!named) return null;
  const [day, name] = /^\d/.test(named[1]!) ? [named[1]!, named[2]!] : [named[2]!, named[1]!];
  const month = MONTHS.findIndex((each) =>
    each.toLowerCase().startsWith(name.slice(0, 3).toLowerCase()),
  );
  return month < 0
    ? null
    : { day: Number(day), month: month + 1, year: Number(named[3]), ambiguous: false };
}

/** The fake's day is always past 12, so its own day and month can never be confused. */
const fakeDate = (n: number): DateParts => ({
  day: 13 + ((n - 1) % 16),
  month: 1 + (Math.floor((n - 1) / 16) % 12),
  year: 1980,
});

/** One key per date, however it is written. */
export function dateKey(real: string): string {
  const date = parse(real);
  if (!date) return real.trim().toLowerCase();
  return `${date.year}-${date.month}-${date.day}${date.ambiguous ? "?" : ""}`;
}

export function fakeDateLike(real: string, n: number): string {
  const date = parse(real);
  const format =
    date && FORMATS.find(({ write }) => write(date).toLowerCase() === real.trim().toLowerCase());
  return (format ?? FORMATS.find(({ order }) => order === "named")!).write(fakeDate(n));
}

/** Each way of writing one date, paired with the other date written the same way. */
function pairs(from: DateParts, to: DateParts, orders: readonly DateFormat["order"][]) {
  const found = new Map<string, string>();
  for (const { order, write } of FORMATS) {
    const key = write(from).toLowerCase();
    if (orders.includes(order) && !found.has(key)) found.set(key, write(to));
  }
  return found;
}

/** Fake date text (lowercase) to the real date in that format; unclear orders are left out. */
export function realDates(real: string, n: number): Map<string, string> {
  const date = parse(real);
  if (!date) return new Map();
  return pairs(fakeDate(n), date, date.ambiguous ? ["dmy"] : ["dmy", "mdy", "named"]);
}

/** Every way a real date may recur, or none when its day and month are unclear. */
export function datesLike(real: string): string[] {
  const date = parse(real);
  return date && !date.ambiguous ? [...pairs(date, date, ["dmy", "mdy", "named"]).keys()] : [];
}

/** Whether `text` still holds the fake date, or is just its month and year or year. */
export function holdsFakeDate(text: string, real: string, n: number): boolean {
  const fake = fakeDate(n);
  const lower = text.toLowerCase();
  if (!lower.includes(String(fake.year % 100))) return false;
  for (const written of pairs(fake, fake, ["dmy", "mdy", "named"]).keys()) {
    const at = lower.indexOf(written);
    if (at < 0 || written.length < 8) continue;
    if (!/\d/.test(lower[at - 1] ?? "") && !/\d/.test(lower[at + written.length] ?? ""))
      return true;
  }
  if (parse(real)?.year === fake.year) return false;
  const name = MONTHS[fake.month - 1]!.toLowerCase();
  const alone = lower.trim().replace(/[\s,/.-]+/g, " ");
  return [
    String(fake.year),
    ...[name, name.slice(0, 3), two(fake.month), String(fake.month)].flatMap((month) => [
      `${month} ${fake.year}`,
      `${fake.year} ${month}`,
    ]),
  ].includes(alone);
}
