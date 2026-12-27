#!/usr/bin/env node
// Build a SELF-CONTAINED ru dictionary chunk for patching official builds.
//
// Since v2 the feature-module dictionaries (*.i18n.ts) are bundled into the
// shared main chunk, so the per-locale chunk Vite emits imports its module
// data from there and cannot be transplanted onto an official build. This
// script bundles the full ru dict (direct keys + settings + all module ru
// blocks) into one standalone ESM file exporting { dict }.
//
// Usage: node scripts/build-ru-chunk.mjs <upstream-checkout-with-ru> <outFile>
// Requires: bun (for `bun build`).
//
// The upstream checkout must already contain i18n/messages/ru.ts +
// ru.settings.ts and the patched module ru blocks (see
// scripts/patch-upstream-sources.mjs).

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';

const [rootArg, outArg] = process.argv.slice(2);
if (!rootArg || !outArg) {
  console.error('usage: node scripts/build-ru-chunk.mjs <upstream-checkout> <outFile>');
  process.exit(2);
}
const root = path.resolve(rootArg);
const outFile = path.resolve(outArg);
const ruTs = path.join(root, 'packages', 'ui', 'src', 'lib', 'i18n', 'messages', 'ru.ts');
if (!fs.existsSync(ruTs)) {
  console.error(`[build-ru-chunk] ERROR: ru.ts not found: ${ruTs}`);
  process.exit(1);
}

const tmpDir = fs.mkdtempSync(path.join(tmpdir(), 'ru-chunk-'));
const entry = path.join(tmpDir, 'entry.ts');
fs.writeFileSync(entry, `import { dict } from ${JSON.stringify(ruTs)};\nexport { dict };\n`);

try {
  execFileSync('bun', ['build', entry, '--outfile', outFile, '--minify', '--format', 'esm'], { stdio: 'pipe' });
} catch (err) {
  console.error(`[build-ru-chunk] ERROR: bun build failed:\n${String(err.stderr || err).slice(0, 800)}`);
  process.exit(1);
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

const src = fs.readFileSync(outFile, 'utf8');
if (!/export\{[^}]*\bas dict\b/.test(src)) {
  console.error('[build-ru-chunk] ERROR: output does not export { dict }');
  process.exit(1);
}
const required = [
  'common.language.russian',
  'settings.routing.auto.title',
  'settings.webSearch.section.provider',
  'settings.integrations.linear.title',
  'usageStats.metric.cost',
  'chat.messageBody.forkDialog.toast.forked',
  'desktopHostSwitcher.instance.localOpenChamber',
  // v2.4.0 modules
  'integrationsCatalog.page.title',
  'integrationsCatalog.entry.linear.description',
  'integrationsCatalog.uninstall.description',
  'settings.gitIdentities.editor.appearance.aria',
  'sidebarFilesTree.search.mode.aria',
  'settings.layout.general.desktopApp.title',
  // v2.5.1 modules
  'session.newWorktree.actions.startFromRepository.change',
  'diffFind.previousAria',
  'filesView.editor.gitHunk.revert',
  'overview.title',
  'chat.sessionNotice.restart',
  'settings.openchamber.defaults.sessionWarming.aria',
  'stacks.preview.label',
  // v2.5.2 modules
  'chat.autocomplete.scope.user',
  'chat.workStatus.guestView.reading',
  'openCodeStatusDialog.heapSnapshot.action',
  'chat.markdown.alert.note',
  'session.newWorktree.discussionNumber',
  'chat.fileMentionAutocomplete.sessionArchived',
  'sessions.sidebar.header.displayMode.keepWorkInPlace',
  'chat.workflow.state.awaitingApproval',
  'sessions.sidebar.work.menu.archive',
  // v2.5.3 modules
  'settings.usage.consoleBudgets.title',
  'documentToolbar.moreActions',
  'settings.openchamber.tools.field.agentImageTool',
  'snippets.field.name',
  // v2.6.0 modules
  'chat.agentStatus.thinking',
  'settings.openchamber.defaults.compaction.title',
  'chat.secretRequest.inputLabel',
  'sessions.sidebar.sections.alsoInProjects',
  'chat.uiBlock.sent',
  'updateDialog.canary.version',
  // v2.6.1
  'review.fileMark.one',
  'chat.uiBlock.source',
  // v2.7.0
  'contextTooltips.git.stageFile',
  'chat.uiBlock.partial',
  'settings.openchamber.tools.field.agentUsageTool',
  // v2.7.1
  'search.omni.searchIn.label',
  'sessions.sidebar.project.copyPath.error',
  // v2.7.2
  'chat.sharePage.unavailable',
  'chat.sharedPage.chip.label',
  'mobile.androidWidget.sessions.title',
  // v2.7.3
  'mobile.instances.heartbeat.latency',
  'settings.layout.general.mobileApp.title',
  'chat.workStatus.subagent.activity.thinking',
  // v2.8.0
  'sessions.sidebar.project.actions.newLead',
  'settings.openchamber.externalPlugin.notice',
  'tray.instance.fallback',
  // v2.8.1
  'settings.openchamber.sessionCost.title',
  'chat.exchange.earlier',
  'chat.uiBlock.strayQuote',
  // v2.8.2
  'contextPanel.browser.auth.title',
  'connection.unavailable.server.title',
  'diffView.reviewed.unreviewedOnly',
  // v2.9.0
  'settings.providers.page.custom.models.prices',
  'settings.layout.general.server.title',
  'workflows.panel.webhook.trigger',
  'settings.themePackage.error.changed',
  // v2.9.1
  'partLoadFailed.title',
  'settings.projects.repository.sharedTitle',
  'usageStats.history.title',
  // v2.10.0
  'settings.account.storage.link.check',
  'machineWork.move.waitingSharedPage',
  'chat.mcpApp.title',
  'fileDownloads.toast.savingTitle',
  // v2.10.1
  'settings.machines.agents',
  'chat.pendingSteer.action.sendAfterReply',
  // v2.10.2
  'chat.imageViewer.strip.label',
  'settings.extensions.capability.workflows',
  // v2.11.0
  'settings.voice.page.provider.opencode',
  'sessions.sidebar.sessionDialogs.worktree.unpushedSubmodulesWarning',
  // v2.11.1
  'chat.pinnedRow.title',
  'sessions.scheduledTasks.projects.withTasks',
  'settings.openchamber.defaults.titleModel.title',
  // v2.11.2
  'lead.squad.attempt',
  'tour.replay',
  'chat.workStatus.list.showMore',
  // v2.12.0
  'windowTransparencyFailure.title',
  'chat.chatInput.noProject',
  // v2.12.1
  'sessionAuth.error.otherMachine',
  'walkthrough.outdated.title',
];
const missing = required.filter((k) => !src.includes(k));
if (missing.length) {
  console.error(`[build-ru-chunk] ERROR: chunk missing keys: ${missing.join(', ')}`);
  process.exit(1);
}
console.log(`[build-ru-chunk] wrote ${outFile} (${src.length} chars), all probe keys present`);
