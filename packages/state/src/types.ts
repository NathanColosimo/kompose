export interface UnlinkAccountInput {
  /** Local Better Auth account row ID, not the provider account ID. */
  accountId: string;
}

export interface AuthClient {
  unlinkAccount: (input: UnlinkAccountInput) => Promise<void>;
}
