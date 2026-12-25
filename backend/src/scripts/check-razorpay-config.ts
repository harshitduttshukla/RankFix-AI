/*
 * Shows the Razorpay configuration this server actually runs with, safely: the public key id, and for each secret its
 * length, character classes, a short fingerprint and where the value came from. Never prints a secret. Read-only at
 * Razorpay (one plan lookup to prove the key pair authenticates).
 *
 *   npm run billing:check-config                      # on the server, from the backend folder
 *   npm run billing:check-config -- --fingerprint     # then paste a candidate secret and press Enter: prints its
 *                                                     # fingerprint to compare (hidden input, not in shell history)
 */
import { prisma } from '../config/database.js';
import { env } from '../config/env.js';
import { configWarnings, razorpayConfigFacts } from '../services/billing/config-check.js';
import { billingStatus } from '../services/billing/config.js';
import { hmacSha256Hex, secretFingerprint } from '../services/billing/provider/hmac.js';
import { paymentProvider } from '../services/billing/provider/index.js';

/**
 * Reads one line without showing it. On a terminal, echo is switched off (raw mode) and nothing typed or pasted is
 * printed; piped input is read as a line. The value is only fingerprinted, never stored or printed.
 */
function readSecretLine(): Promise<string> {
  const stdin = process.stdin;
  if (!stdin.isTTY) {
    return new Promise((resolve) => {
      let buf = '';
      stdin.setEncoding('utf8');
      stdin.on('data', (d: string) => (buf += d));
      stdin.on('end', () => resolve(buf.split('\n')[0]!.replace(/\r$/, '')));
    });
  }
  return new Promise((resolve, reject) => {
    let buf = '';
    stdin.setRawMode(true);
    stdin.setEncoding('utf8');
    const done = (fn: () => void) => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener('data', onData);
      process.stderr.write('\n');
      fn();
    };
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') return done(() => resolve(buf));
        if (ch === '\u0003') return done(() => reject(new Error('Cancelled')));
        if (ch === '\u007f' || ch === '\b') buf = buf.slice(0, -1);
        else if (ch >= ' ') buf += ch;
      }
    };
    stdin.on('data', onData);
    stdin.resume();
  });
}

async function fingerprintFromStdin() {
  process.stderr.write('Paste the secret and press Enter (input is hidden, and nothing is stored): ');
  const v = await readSecretLine();
  console.log(`length ${v.length}  fingerprint ${secretFingerprint(v)}`);
}

async function main() {
  if (process.argv.includes('--fingerprint')) return fingerprintFromStdin();
  const f = razorpayConfigFacts();
  console.log(`cwd ${f.cwd}`);
  console.log(`.env ${f.envFile ?? 'not found'}`);
  console.log(`mode ${f.mode} (PAYMENT_MODE=${env.PAYMENT_MODE}), key id prefix matches: ${f.keyIdPrefixMatchesMode ? 'yes' : 'NO'}`);
  for (const s of f.secrets) {
    console.log(`${s.name.padEnd(24)} ${s.set ? `length ${String(s.length).padStart(3)}  ${s.name === 'RAZORPAY_KEY_ID' ? 'value' : 'fingerprint'} ${s.fingerprint}  source ${s.source}` : 'NOT SET'}`);
  }
  for (const l of f.envLines) console.log(`.env ${l.name.padEnd(24)} lines ${l.occurrences}  quoted ${l.quoted}  "#" truncation ${l.truncatedByHash}  CR ${l.carriageReturn}`);
  // Known-answer test: the HMAC code on this machine gives the published result.
  const kat = hmacSha256Hex('key', 'The quick brown fox jumps over the lazy dog') === 'f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8';
  console.log(`HMAC-SHA256 self-test: ${kat ? 'ok' : 'FAILED'}`);

  const status = billingStatus();
  if (status.enabled) {
    const provider = paymentProvider();
    const planId = env.RAZORPAY_BASIC_MONTHLY_PLAN_ID;
    try {
      const plan = planId ? await provider.fetchPlan(planId) : (await provider.listPlans())[0];
      console.log(`Razorpay API with this key pair: authenticated${plan ? ` (read ${plan.id})` : ''}`);
    } catch (err) {
      console.log(`Razorpay API with this key pair: FAILED (${err instanceof Error ? err.message : String(err)})`);
    }
  } else {
    console.log(`Billing is not enabled (${status.reason}); API check skipped.`);
  }

  const warnings = configWarnings(f);
  console.log(warnings.length ? `\nWarnings:\n${warnings.map((w) => `  - ${w}`).join('\n')}` : '\nNo configuration problems found.');
  console.log(`
Compare these fingerprints with the values you expect (run "npm run billing:check-config -- --fingerprint" anywhere
and paste the value). A key secret that authenticates but does not match the secret shown when the key was last
regenerated means Razorpay is still accepting an older secret during a rotation window, while checkout signatures
are made with the new one.`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
