export function googleAccountValues(userId: string) {
  const now = new Date();
  return {
    accessToken: "test-token",
    accessTokenExpiresAt: new Date(now.getTime() + 3_600_000),
    createdAt: now,
    providerId: "google",
    updatedAt: now,
    userId,
  };
}
