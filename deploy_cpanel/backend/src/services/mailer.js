'use strict';
/**
 * SMTP mailer (nodemailer). First email sender in the backend — built for
 * marketing campaigns (docs/EMAIL_CAMPAIGNS.md); transactional email (OTP,
 * password reset) stays with Firebase and must not move here casually.
 *
 * Fail closed: with SMTP_HOST / SMTP_USER / SMTP_PASS unset, sendMail
 * throws 503 SMTP_NOT_CONFIGURED and nothing is sent or reported sent.
 * Credentials come from env only, never logged.
 */
const { ApiError } = require('../utils/errors');
const { Logger } = require('../utils/logger');

let transportOverride = null;
let cachedTransport = null;
let cachedFingerprint = null;

function smtpConfig() {
  const port = Number(process.env.SMTP_PORT) || 587;
  return {
    host: process.env.SMTP_HOST || '',
    port,
    // Explicit SMTP_SECURE wins; otherwise 465 = implicit TLS, else STARTTLS.
    secure: process.env.SMTP_SECURE !== undefined
      ? process.env.SMTP_SECURE === 'true'
      : port === 465,
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.SMTP_FROM || process.env.SMTP_USER || '',
  };
}

function isConfigured() {
  const c = smtpConfig();
  return Boolean(c.host && c.user && c.pass && c.from);
}

function requireConfigured() {
  if (!isConfigured()) {
    throw new ApiError(
      503,
      'Email sending is not configured on the server yet (SMTP env unset).',
      'SMTP_NOT_CONFIGURED',
    );
  }
}

function transport() {
  if (transportOverride) return transportOverride;
  requireConfigured();
  const c = smtpConfig();
  const fingerprint = `${c.host}|${c.port}|${c.secure}|${c.user}`;
  if (!cachedTransport || cachedFingerprint !== fingerprint) {
    // Lazy require so unconfigured deploys/tests never load nodemailer.
    const nodemailer = require('nodemailer');
    cachedTransport = nodemailer.createTransport({
      host: c.host,
      port: c.port,
      secure: c.secure,
      auth: { user: c.user, pass: c.pass },
    });
    cachedFingerprint = fingerprint;
  }
  return cachedTransport;
}

/**
 * Send one email. Throws ApiError(503) when unconfigured; transport errors
 * propagate to the caller (campaign processor records them per recipient).
 * Returns { messageId }.
 */
async function sendMail({ to, subject, text, html, headers = {} }) {
  requireConfigured();
  if (!to || !subject || (!text && !html)) {
    throw new ApiError(400, 'to, subject and a body are required.', 'INVALID_EMAIL');
  }
  const info = await transport().sendMail({
    from: smtpConfig().from,
    to,
    subject: String(subject).slice(0, 300),
    ...(text ? { text } : {}),
    ...(html ? { html } : {}),
    headers,
  });
  Logger.info(`Email sent to ${String(to).replace(/^[^@]+/, '***')} (${info.messageId || 'no-id'})`);
  return { messageId: info.messageId || null };
}

module.exports = {
  smtpConfig,
  isConfigured,
  requireConfigured,
  sendMail,
  _setTransportForTests(fn) { transportOverride = fn ? { sendMail: fn } : null; },
  _resetForTests() { transportOverride = null; cachedTransport = null; cachedFingerprint = null; },
};
