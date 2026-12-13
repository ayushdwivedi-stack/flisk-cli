// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT

// The timer fires once an hour (crons in wrangler.toml). GitHub's own schedule can go hours
// without firing, so this Worker starts the runs instead.
// - Every 5 hours (UTC hours 0, 5, 10, 15, 20) it starts the Discord badge bot, which handles
//   new claims and syncs tier and belt roles in the same run.
// - Every hour it starts the Cilytics collect (https://cilytics.flisk.si/), whose hourly
//   schedule in flisk-sh/cilytics went a whole afternoon without one run.

const WORKFLOW = "https://api.github.com/repos/flisk-sh/flisk-cli/actions/workflows/discord-founding-role.yml/dispatches";

export const BOT_EVERY_HOURS = 5;

export const CILYTICS = "https://api.github.com/repos/flisk-sh/cilytics/actions/workflows/cilytics.yml/dispatches";

const botHour = (scheduledTime) => new Date(scheduledTime).getUTCHours() % BOT_EVERY_HOURS === 0;

async function dispatch(url, token, body, fetchImpl) {
  if (!token) throw new Error("GITHUB_DISPATCH_TOKEN is not set.");
  const response = await fetchImpl(url, {
    method: "POST",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "flisk-discord-bot-trigger",
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status}: ${await response.text()}`);
}

// Returns false when this hour is not a bot hour, so callers and tests can tell.
export async function startBot(scheduledTime, token, fetchImpl = fetch) {
  if (!botHour(scheduledTime)) return false;
  await dispatch(WORKFLOW, token, { ref: "main", inputs: { claims_only: "false" } }, fetchImpl);
  return true;
}

export async function startCilytics(token, fetchImpl = fetch) {
  await dispatch(CILYTICS, token, { ref: "main" }, fetchImpl);
}

export default {
  scheduled(controller, env, ctx) {
    // Separate promises: a Cilytics failure never stops the bot, and each error shows on its own.
    ctx.waitUntil(startBot(controller.scheduledTime, env.GITHUB_DISPATCH_TOKEN));
    ctx.waitUntil(startCilytics(env.GITHUB_DISPATCH_TOKEN));
  },
};
