-- Sites where the person asked not to be offered an app in place of the browser again.
ALTER TABLE "user" ADD COLUMN "appSuggestionsDismissed" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
