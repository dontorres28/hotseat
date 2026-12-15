// Wrap a socket payload handler so one malformed packet can't crash the server:
// a null/garbage payload is normalized to {} (so destructuring is safe), and any
// throw inside the handler is contained instead of killing the single process.
export function safeHandler(event, fn) {
  return (data, ack) => {
    try { return fn(data ?? {}, ack); }
    catch (e) { console.error(`socket ${event}:`, e?.message || e); }
  };
}
