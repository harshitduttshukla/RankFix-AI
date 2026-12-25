import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'dotenv';
import { env } from '../../config/env.js';
import { paymentMode } from './config.js';
import { secretFingerprint } from './provider/hmac.js';

/*
 * Safe facts about the Razorpay configuration a process is actually running with. Nothing here reveals a secret:
 * only lengths, character classes and short fingerprints, which you compare with the same facts computed from the
 * value you expect (for example on your own computer with the same command).
 */

const KEYS = ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET'] as const;
type Key = (typeof KEYS)[number];

export interface SecretFacts {
  name: Key;
  set: boolean;
  length: number;
  fingerprint: string | null;
  /** Only letters and digits (Razorpay key ids and secrets are). */
  alphanumeric: boolean;
  hasWhitespace: boolean;
  hasNonAscii: boolean;
  hasQuote: boolean;
  /** Where the running value came from, compared with the .env file next to the process. */
  source: 'env_file' | 'process_env_differs_from_env_file' | 'process_env_only' | 'unset';
}

export interface EnvLineFacts {
  name: Key;
  occurrences: number;
  quoted: boolean;
  /** An unquoted value containing "#": dotenv treats the rest of the line as a comment and truncates the value. */
  truncatedByHash: boolean;
  trailingWhitespace: boolean;
  carriageReturn: boolean;
}

export interface ConfigFacts {
  cwd: string;
  envFile: string | null;
  mode: string;
  keyIdPrefixMatchesMode: boolean;
  secrets: SecretFacts[];
  envLines: EnvLineFacts[];
}

function facts(name: Key, value: string | undefined, fileValue: string | undefined): SecretFacts {
  const v = value ?? '';
  return {
    name,
    set: Boolean(value),
    length: v.length,
    // The key id is public: show it whole. Secrets: fingerprint only.
    fingerprint: name === 'RAZORPAY_KEY_ID' ? (value ?? null) : secretFingerprint(value),
    alphanumeric: /^[A-Za-z0-9_]*$/.test(v),
    hasWhitespace: /\s/.test(v),
    hasNonAscii: /[^\x20-\x7e]/.test(v),
    hasQuote: /["'`]/.test(v),
    source: !value ? 'unset' : fileValue === undefined ? 'process_env_only' : fileValue === value ? 'env_file' : 'process_env_differs_from_env_file',
  };
}

function lineFacts(name: Key, text: string): EnvLineFacts {
  const lines = text.split('\n').filter((l) => new RegExp(`^\\s*(export\\s+)?${name}\\s*=`).test(l));
  const last = lines.at(-1) ?? '';
  const raw = last.replace(/^[^=]*=/, '');
  const value = raw.replace(/\r$/, '');
  const quoted = /^\s*(["'`]).*\1\s*$/.test(value);
  return {
    name,
    occurrences: lines.length,
    quoted,
    truncatedByHash: !quoted && value.includes('#'),
    trailingWhitespace: /[ \t]+$/.test(value),
    carriageReturn: raw.endsWith('\r'),
  };
}

/** Facts about the configuration of this process (the values the API and worker actually use). */
export function razorpayConfigFacts(cwd = process.cwd()): ConfigFacts {
  const envFile = path.join(cwd, '.env');
  const text = existsSync(envFile) ? readFileSync(envFile, 'utf8') : null;
  const file = text ? parse(text) : {};
  const running: Record<Key, string | undefined> = { RAZORPAY_KEY_ID: env.RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET: env.RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET: env.RAZORPAY_WEBHOOK_SECRET };
  const mode = paymentMode();
  return {
    cwd,
    envFile: text === null ? null : envFile,
    mode,
    keyIdPrefixMatchesMode: (env.RAZORPAY_KEY_ID ?? '').startsWith(mode === 'LIVE' ? 'rzp_live_' : 'rzp_test_'),
    secrets: KEYS.map((k) => facts(k, running[k], file[k])),
    envLines: text === null ? [] : KEYS.map((k) => lineFacts(k, text)),
  };
}

/** Problems worth fixing, in plain words. Empty when nothing looks wrong. */
export function configWarnings(f: ConfigFacts): string[] {
  const out: string[] = [];
  if (!f.envFile) out.push(`No .env file in ${f.cwd}: the values come from the process environment only. Start the API and worker from the backend folder.`);
  if (!f.keyIdPrefixMatchesMode) out.push(`RAZORPAY_KEY_ID does not start with the prefix for ${f.mode} mode.`);
  for (const s of f.secrets) {
    if (!s.set) out.push(`${s.name} is not set.`);
    if (s.source === 'process_env_differs_from_env_file') out.push(`${s.name}: the running value differs from the .env file. An older value is set in the process environment (PM2's saved environment or a shell export) and dotenv does not override it.`);
    if (s.hasWhitespace || s.hasNonAscii || s.hasQuote) out.push(`${s.name} contains ${[s.hasWhitespace && 'whitespace', s.hasNonAscii && 'a non-ASCII or invisible character', s.hasQuote && 'a quote'].filter(Boolean).join(' and ')}: probably pasted with extra characters.`);
    if (s.name !== 'RAZORPAY_WEBHOOK_SECRET' && s.set && !s.alphanumeric) out.push(`${s.name} has characters Razorpay keys never contain.`);
  }
  const keySecret = f.secrets.find((s) => s.name === 'RAZORPAY_KEY_SECRET');
  const hookSecret = f.secrets.find((s) => s.name === 'RAZORPAY_WEBHOOK_SECRET');
  if (keySecret?.fingerprint && keySecret.fingerprint === hookSecret?.fingerprint) out.push('RAZORPAY_WEBHOOK_SECRET is the same as the key secret. It works, but use a separate webhook secret.');
  for (const l of f.envLines) {
    if (l.occurrences > 1) out.push(`${l.name} appears ${l.occurrences} times in .env: keep one line.`);
    if (l.truncatedByHash) out.push(`${l.name} is unquoted and contains "#": everything from "#" on is dropped. Wrap the value in double quotes.`);
    if (l.trailingWhitespace && l.quoted) out.push(`${l.name} has spaces after the closing quote.`);
  }
  return out;
}
