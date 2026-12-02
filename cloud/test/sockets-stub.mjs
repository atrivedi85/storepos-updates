export function connect(...args) {
  if (globalThis.testSmtpConnect) return globalThis.testSmtpConnect(...args);
  throw new Error('email is not available in tests');
}
