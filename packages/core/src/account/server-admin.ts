/** The account fields that decide who administers this server. */
export type AdminAccount = {
  email: string;
  emailVerified: boolean;
  serverAdmin: boolean;
  deactivatedAt: Date | null;
  accountTeardownStarted: boolean;
};

/** `admins` are the operator's own list (RAKAZO_ADMIN_EMAILS), lowercased. */
export function isVerifiedAdmin(admins: readonly string[], user: AdminAccount | null): boolean {
  return Boolean(
    user?.emailVerified &&
      !user.deactivatedAt &&
      !user.accountTeardownStarted &&
      (user.serverAdmin || admins.includes(user.email.toLowerCase())),
  );
}
