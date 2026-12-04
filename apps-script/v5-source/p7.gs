function resultPage(next, kind) {
  var safe = String(next).replace(/"/g, "%22");
  var head =
    "<!DOCTYPE html><html><head><meta charset=\"utf-8\">" +
    "<title>God Knew Her Name March on Washington</title>" +
    "<style>body{font-family:Georgia,serif;background:#FAF7F2;color:#30292E;" +
    "text-align:center;padding:3em 1em} p{max-width:34em;margin:0 auto 1em} a{color:#9E540E}</style></head><body>";
  // Perspective framing (owner direction, Nov 29, 2026): the march
  // name means nothing to people who never heard the song, so every
  // form landing page carries the Toni Green / song line first.
  var frame = "<p>God Knew Her Name March on Washington takes its name from 'God Knew Her Name,' the song by Toni Green. It is a testimony for people who prayed, served, and carried pain quietly and were still seen by God. This gathering carries that testimony to Washington.</p>";
  var cont = "<p><a href=\"" + safe + "\" target=\"_top\">Continue to the march site</a></p>";
  var html;
  if (kind === "success") {
    html = head + frame + "<p>Thank you. Your submission has been sent.</p>" + cont + "</body></html>";
  } else if (kind === "email") {
    html = head + frame +
      "<p>Your submission could not be accepted because the email address was missing or did not look complete.</p>" +
      "<p>Your confirmation is sent by email, so a valid email address is required. Please go back and submit again with a valid email address. What you sent has been passed to the organizing team.</p>" +
      cont + "</body></html>";
  } else if (kind === "email-recorded") {
    html = head + frame +
      "<p>Your submission could not be accepted because the email address was missing or did not look complete.</p>" +
      "<p>Your confirmation is sent by email, so a valid email address is required. Please go back and submit again with a valid email address. What you sent has been recorded for the organizing team.</p>" +
      cont + "</body></html>";
  } else if (kind === "confirmation") {
    html = head + frame +
      "<p>Your registration has been received and recorded, but the confirmation email could not be sent just now.</p>" +
      "<p>The organizing team has been alerted to arrange a resend of your confirmation. Please keep an eye on your inbox and spam folder.</p>" +
      cont + "</body></html>";
  } else if (kind === "recorded-confirmation-pending") {
    html = head + frame +
      "<p>Your submission has been received and recorded, but your confirmation email has not been sent yet.</p>" +
      "<p>We could not automatically leave a resend request for the organizing team. Please contact the organizing team through the " +
      "<a href=\"" + SITE_BASE + "contact/\" target=\"_top\">Contact page</a> so they can arrange your confirmation.</p>" +
      cont + "</body></html>";
  } else if (kind === "recorded-not-notified") {
    html = head + frame +
      "<p>Your submission has been received and recorded.</p>" +
      "<p>We could not notify the organizing team just now, and no confirmation email is sent for this form. Your submission is saved in the team's records. If your matter needs a timely reply, please also reach the organizing team through the " +
      "<a href=\"" + SITE_BASE + "contact/\" target=\"_top\">Contact page</a>.</p>" +
      cont + "</body></html>";
  } else if (kind === "recorded") {
    html = head + frame +
      "<p>Your submission has been received and recorded.</p>" +
      "<p>The confirmation email could not be sent just now. A note has been left for the organizing team to send it. Please keep an eye on your inbox and spam folder, and reach the organizing team through the " +
      "<a href=\"" + SITE_BASE + "contact/\" target=\"_top\">Contact page</a> if it does not arrive.</p>" +
      cont + "</body></html>";
  } else if (kind === "oversize-recorded") {
    html = head + frame +
      "<p>Your submission exceeded the size this form can accept, so it could not be completed.</p>" +
      "<p>What you sent has been recorded for the organizing team. To complete your submission, please shorten it and send it again.</p>" +
      cont + "</body></html>";
  } else if (kind === "oversize") {
    html = head + frame +
      "<p>Your submission exceeded the size this form can accept, so it could not be completed.</p>" +
      "<p>What you sent has been passed to the organizing team as received. To complete your submission, please shorten it and send it again.</p>" +
      cont + "</body></html>";
  } else if (kind === "record-failed") {
    html = head + frame +
      "<p>Your submission has reached the organizing team, but it could not be recorded in the registration system just now.</p>" +
      "<p>The team has your full submission and has been alerted. If a confirmation email applies to this form, it will follow once your registration is entered. Please keep an eye on your inbox and spam folder.</p>" +
      cont + "</body></html>";
  } else if (kind === "confirmation-unalerted") {
    html = head + frame +
      "<p>Your registration has been received and recorded, but the confirmation email could not be sent just now.</p>" +
      "<p>Please reach the organizing team through the " +
      "<a href=\"" + SITE_BASE + "contact/\" target=\"_top\">Contact page</a> and mention that your confirmation email did not arrive.</p>" +
      cont + "</body></html>";
  } else {
    html = head + frame +
      "<p>Something went wrong and your submission could not be sent.</p>" +
      "<p>Please try again, or reach the organizing team through the " +
      "<a href=\"" + SITE_BASE + "contact/\" target=\"_top\">Contact page</a>.</p></body></html>";
  }
  return HtmlService.createHtmlOutput(html);
}

// ------------------------------------------------------------------
// qrcode-generator 1.4.4 — QR Code Generator for JavaScript
// Copyright (c) Kazuhiko Arase. Licensed under the MIT License.
// Project: https://github.com/kazuhikoarase/qrcode-generator
// Inlined in v3.7 (Nov 30, 2026) so the ticket page can render a
// scannable QR code of the ticket number with no external fetch.
// ------------------------------------------------------------------