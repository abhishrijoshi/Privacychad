/**
 * The privacychad app server. Release builds of the phone app and the desktop app's Cloud choice
 * use it when no other server is set, so a build never depends on an environment variable to
 * find it. It is also the passkey relying party: the server derives that from its web origin.
 */
export const PRIVACYCHAD_SERVER_URL = "https://app.privacychad.com";
