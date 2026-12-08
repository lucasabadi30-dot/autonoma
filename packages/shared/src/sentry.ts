/**
 * Sentry v11 `dataCollection` for every service: collect nothing that could
 * carry personal data or secrets (payment webhooks, tokens, emails, agent
 * prompts). Plain object so this package does not depend on Sentry.
 */
export const SENTRY_DATA_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [] as never[],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
} as const;
