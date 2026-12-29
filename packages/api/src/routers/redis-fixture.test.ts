// The fixed-window rate limiter reads success, used requests and TTL in ms.
export const allowRequest = () => Promise.resolve([1, 1, 60_000]);

export function unexpectedSubscription(): never {
  throw new Error("Unexpected subscription");
}

export function recordPublications() {
  const published: { channel: string; message: string }[] = [];
  const publish = (channel: string, message: string) => {
    published.push({ channel, message });
    return Promise.resolve(1);
  };
  return { publish, published };
}
