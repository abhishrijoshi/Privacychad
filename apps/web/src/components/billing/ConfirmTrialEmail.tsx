import { Trans, useLingui } from "@lingui/react/macro";
import type { BillingStatus } from "@rakazo/contracts";
import { freeTrialText } from "@rakazo/i18n/billing";
import { Button, toast } from "@rakazo/ui-web";
import { useState } from "react";
import { authClient } from "../../lib/auth/auth";
import { useSignOut } from "../../lib/auth/sign-out";
import { authErrorText } from "../../lib/query/user-error";
import { AuthFrame, submitClass } from "../../pages/auth/AuthFrame";
import { AccountMenu } from "../account/AccountMenu";

/**
 * The free trial waits for a confirmed address. Sign-up already sent the link; the app reads the
 * plan again when this window is focused, so coming back from the mail moves on by itself.
 */
export function ConfirmTrialEmail({
  status,
  onChoosePlan,
}: {
  status: BillingStatus;
  onChoosePlan: () => void;
}) {
  const { t, i18n } = useLingui();
  const email = authClient.useSession().data?.user.email;
  const [pending, setPending] = useState(false);
  const { signingOut, logOut } = useSignOut("/sign-in", toast.error);
  const text = freeTrialText(status, i18n.locale || "en");

  async function resend() {
    if (!email || pending) return;
    setPending(true);
    try {
      const { error } = await authClient.sendVerificationEmail({ email });
      if (error) toast.error(authErrorText(error, t`Could not send the email`));
      else toast.success(t`Email sent`);
    } catch {
      toast.error(t`Could not reach the server`);
    } finally {
      setPending(false);
    }
  }

  return (
    <AuthFrame
      title={text?.title}
      onSubmit={(event) => {
        event.preventDefault();
        window.location.reload();
      }}
    >
      <div data-testid="confirm-trial-email" className="flex w-full flex-col items-center">
        <AccountMenu disabled={pending} signingOut={signingOut} onLogOut={() => void logOut()} />
        <p className="text-center text-body text-muted-foreground">{text?.detail}</p>
        {email ? <p className="mt-2 text-center text-body font-medium">{email}</p> : null}
        <Button type="submit" size="xl" disabled={signingOut} className={`${submitClass} mt-6`}>
          <Trans>I've confirmed it</Trans>
        </Button>
        <Button
          type="button"
          size="xl"
          variant="secondary"
          disabled={pending || signingOut || !email}
          className={submitClass}
          onClick={() => void resend()}
        >
          <Trans>Send the link again</Trans>
        </Button>
        {status.canManage ? (
          <Button type="button" variant="ghost" className="mt-3" onClick={onChoosePlan}>
            <Trans>Choose a plan</Trans>
          </Button>
        ) : null}
      </div>
    </AuthFrame>
  );
}
