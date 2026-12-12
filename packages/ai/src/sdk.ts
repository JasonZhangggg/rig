// Anthropic's SDK is a large download that matters only once someone asks Rig something with their own key, so it's
// fetched then, not with the app.
import type Anthropic from "@anthropic-ai/sdk";

type Sdk = typeof Anthropic;
type ErrorKind = "APIError" | "APIUserAbortError" | "AuthenticationError" | "PermissionDeniedError" | "RateLimitError" | "APIConnectionError" | "BadRequestError";

let sdk: Sdk | undefined;
let loading: Promise<Sdk> | undefined;

/** Anthropic's SDK, fetched the first time it's needed. */
export function loadSdk(): Promise<Sdk> {
  return (loading ??= import("@anthropic-ai/sdk").then((m) => (sdk = m.default), (e) => { loading = undefined; throw e; }));
}

/** An error of this kind from Anthropic's SDK. Before the SDK has loaded nothing can have thrown one. */
export function sdkError<K extends ErrorKind>(e: unknown, kind: K): e is InstanceType<Sdk[K]> {
  return !!sdk && e instanceof sdk[kind];
}
