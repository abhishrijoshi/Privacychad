import type { Creator, CreatorInput } from "@rakazo/contracts";
import { CREATOR_PAYOUT_MIN_MINOR } from "@rakazo/contracts";
import { formatPlanAmount } from "@rakazo/i18n/billing";
import {
  Badge,
  Button,
  buttonVariants,
  Field,
  FieldLabel,
  Input,
  SectionHeading,
  Spinner,
  Switch,
  toast,
} from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft } from "lucide-react";
import type { ComponentProps, FormEvent } from "react";
import { useId, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { CopyButton } from "../../components/CopyButton";
import { ErrorNotice } from "../../components/ErrorNotice";
import { PageLoading } from "../../components/PageLoading";
import { WindowChrome } from "../../components/WindowChrome";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { errorDetails, errorText } from "../../lib/query/user-error";

// Only the person running this server opens this page, so its text is English and not translated.
const rupees = (minor: number) => formatPlanAmount(minor, "en-IN");

type Change =
  | { save: CreatorInput }
  | { attach: { id: string; email: string } }
  | { markPaid: { id: string; amountMinor: number } };

export function AdminCreatorsPage() {
  const me = useQuery(useSpaceQueries().me.queryOptions());
  if (me.isPending) return <PageLoading />;
  if (!me.data?.isAdmin) return <Navigate to="/app" replace />;
  return (
    <div className="flex h-full min-w-0 flex-col overflow-hidden bg-background text-foreground">
      <WindowChrome />
      <header className="flex items-center gap-3 border-b px-4 py-3">
        <Link
          to="/admin"
          className={buttonVariants({ variant: "ghost", size: "icon" })}
          aria-label="Back"
        >
          <ChevronLeft />
        </Link>
        <SectionHeading as="h2">Creators</SectionHeading>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl space-y-6 px-4 py-6">
          <Creators />
        </div>
      </main>
    </div>
  );
}

function Creators() {
  const queries = useSpaceQueries();
  const creators = useQuery(queries.creators.list.queryOptions());
  const [adding, setAdding] = useState(false);
  if (creators.isPending) return <Spinner className="mx-auto size-5" aria-label="Loading" />;
  if (creators.isError)
    return (
      <ErrorNotice error={errorDetails(creators.error, "Could not load creators")}>
        <Button variant="outline" size="sm" onClick={() => void creators.refetch()}>
          Retry
        </Button>
      </ErrorNotice>
    );
  return (
    <>
      <p className="text-body-sm text-muted-foreground">
        A creator earns their percent of each payment, before fees, for the months you set, counted
        from the customer's first payment. You send the money yourself, then mark it as paid.
      </p>
      {creators.data.map((creator) => (
        <CreatorCard key={creator.id} creator={creator} />
      ))}
      {adding || creators.data.length === 0 ? (
        <section aria-label="New creator" className="rounded-xl border border-border p-4">
          <CreatorForm onDone={() => setAdding(false)} />
        </section>
      ) : (
        <Button onClick={() => setAdding(true)}>Add creator</Button>
      )}
    </>
  );
}

function useCreatorChange(onSaved?: (input: Change) => void) {
  const queries = useSpaceQueries();
  return useSave({
    save: (input: Change, rpc) =>
      "save" in input
        ? rpc.creators.save(input.save)
        : "attach" in input
          ? rpc.creators.attach(input.attach)
          : rpc.creators.markPaid(input.markPaid),
    stale: [queries.creators.list.key()],
    onSaved: (_saved, input) => onSaved?.(input),
    onFailed: (error) => toast.error(errorText(error, "Could not save")),
  });
}

function CreatorCard({ creator }: { creator: Creator }) {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [email, setEmail] = useState("");
  const change = useCreatorChange((input) => {
    if ("attach" in input) setEmail("");
    setConfirming(false);
  });
  const { owedMinor } = creator;
  return (
    <section
      aria-label={creator.name}
      className="space-y-4 rounded-xl border border-border p-4 text-body-sm"
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <SectionHeading>{creator.name}</SectionHeading>
          <p className="text-muted-foreground">
            Code {creator.code}, {creator.percent}% for {creator.months}{" "}
            {creator.months === 1 ? "month" : "months"}
          </p>
          {creator.payoutNote ? <p className="break-words">Pay to: {creator.payoutNote}</p> : null}
        </div>
        {creator.active ? null : <Badge variant="outline">Off</Badge>}
        {owedMinor >= CREATOR_PAYOUT_MIN_MINOR ? (
          <Badge variant="secondary">Ready to pay</Badge>
        ) : null}
        <CopyButton text={creator.url} variant="secondary" fallbackTitle="Copy link" />
        <Button variant="ghost" size="sm" onClick={() => setEditing(!editing)}>
          {editing ? "Close" : "Edit"}
        </Button>
      </div>
      {editing ? <CreatorForm creator={creator} onDone={() => setEditing(false)} /> : null}
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Figure label="Joined" value={String(creator.customers)} />
        <Figure label="Paying" value={String(creator.paying)} />
        <Figure label="Earned" value={rupees(creator.earnedMinor)} />
        <Figure label="Paid" value={rupees(creator.paidMinor)} />
        <Figure label="Owed" value={rupees(owedMinor)} />
      </dl>
      <div className="flex flex-wrap items-center gap-2">
        {owedMinor <= 0 ? null : confirming ? (
          <>
            <span>Have you sent {rupees(owedMinor)}?</span>
            <Button
              size="sm"
              disabled={change.pending}
              onClick={() => change.run({ markPaid: { id: creator.id, amountMinor: owedMinor } })}
            >
              Yes, mark as paid
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </>
        ) : (
          <Button size="sm" onClick={() => setConfirming(true)}>
            Mark {rupees(owedMinor)} as paid
          </Button>
        )}
      </div>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          change.run({ attach: { id: creator.id, email } });
        }}
      >
        <Input
          type="email"
          required
          maxLength={254}
          aria-label="Customer email"
          placeholder="Add a customer who joined without the link: email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <Button type="submit" variant="outline" disabled={change.pending || !email.trim()}>
          Add
        </Button>
      </form>
      {creator.payouts.length ? (
        <div>
          <p className="text-muted-foreground">Payments sent</p>
          <ul className="mt-2 space-y-1">
            {creator.payouts.map((payout) => (
              <li key={payout.id}>
                {new Date(payout.createdAt).toLocaleDateString("en-IN", { dateStyle: "medium" })}:{" "}
                {rupees(payout.amountMinor)}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-body font-medium">{value}</dd>
    </div>
  );
}

function CreatorForm({ creator, onDone }: { creator?: Creator; onDone: () => void }) {
  const [draft, setDraft] = useState({
    name: creator?.name ?? "",
    code: creator?.code ?? "",
    percent: String(creator?.percent ?? 5),
    months: String(creator?.months ?? 6),
    payoutNote: creator?.payoutNote ?? "",
    active: creator?.active ?? true,
  });
  const activeId = useId();
  const change = useCreatorChange(onDone);
  const text = (key: "name" | "code" | "percent" | "months" | "payoutNote") => ({
    value: draft[key],
    onChange: (event: { target: { value: string } }) =>
      setDraft({ ...draft, [key]: event.target.value }),
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    change.run({
      save: {
        ...(creator && { id: creator.id }),
        ...draft,
        percent: Number(draft.percent),
        months: Number(draft.months),
      },
    });
  }
  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
      <TextField label="Name" required maxLength={100} {...text("name")} />
      <TextField
        label="Code"
        required
        minLength={3}
        maxLength={64}
        pattern="[A-Za-z0-9_\-]+"
        title="Letters, digits, _ or -"
        {...text("code")}
      />
      <TextField
        label="Percent of each payment"
        type="number"
        required
        min={0.01}
        max={100}
        step={0.01}
        {...text("percent")}
      />
      <TextField
        label="Months"
        type="number"
        required
        min={1}
        max={120}
        step={1}
        {...text("months")}
      />
      <TextField label="UPI ID or bank details" maxLength={200} {...text("payoutNote")} />
      <Field>
        <FieldLabel htmlFor={activeId}>Accept new customers</FieldLabel>
        <Switch
          id={activeId}
          checked={draft.active}
          onCheckedChange={(active) => setDraft({ ...draft, active })}
        />
      </Field>
      {creator ? (
        <p className="text-body-sm text-muted-foreground sm:col-span-2">
          A new percent applies to later payments. New months apply to customers who join later.
        </p>
      ) : null}
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" disabled={change.pending}>
          Save
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function TextField({ label, ...input }: { label: string } & ComponentProps<typeof Input>) {
  const id = useId();
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input id={id} {...input} />
    </Field>
  );
}
