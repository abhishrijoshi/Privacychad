/** Why a call carrying part of a stand-in value was not run, and how to get the real one through. */
export function leftoverFakeRefusal(kinds: readonly string[]): string {
  const details = kinds.map((kind) => kind.replace(/_/g, " ")).join(", ");
  return `Not run: this call contains an altered or partial private value (${details}). Private values in this chat are stand-ins, replaced with the real ones only when complete. Use the value whole, exactly as it appears in the chat, in one field. If the form splits it or needs another format, ask the user to enter it or to give it in that format. Never invent or shorten it.`;
}
