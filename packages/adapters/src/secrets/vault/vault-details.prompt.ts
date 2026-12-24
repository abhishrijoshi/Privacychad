import { MY_DETAILS_NAME } from "@rakazo/contracts";

export const NO_DETAILS = `The user has saved no details. Offer to keep them with request_secret: credential name "${MY_DETAILS_NAME}", auth {type:"contact"}. Otherwise ask for what the form needs and type it with fill.`;

export const DETAILS_NEED_PAGE =
  "The user's details are typed only on an HTTPS page. Open the form and take a fresh browser_snapshot first.";

export const DETAILS_NOT_ALLOWED =
  "This types the user's details where they have not allowed it, so nothing was typed. Call the tool again; that asks the user.";

export const detailsMissing = (fields: readonly string[]) =>
  `My details has no ${fields.join(", ")}, so nothing was typed. Ask the user for it, or leave it out.`;

export const DETAILS_BY_FIELD = "Type the user's own details with browser_act fill_details.";

export const CONTACT_IS_READABLE =
  "A contact is not secret: read it with list_secrets and type it with browser_act fill.";
