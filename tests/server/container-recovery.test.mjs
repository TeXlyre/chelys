// tests/server/container-recovery.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const manager = fs.readFileSync(
	new URL('../../src/plugin-host/RecipeManager.ts', import.meta.url),
	'utf8',
);
const daemon = fs.readFileSync(
	new URL('../../server/daemon.mjs', import.meta.url),
	'utf8',
);
const tauri = fs.readFileSync(
	new URL('../../src-tauri/src/lib.rs', import.meta.url),
	'utf8',
);

test('recipe start reuses an existing running container or attaches to a stopped one', () => {
	assert.match(manager, /existingContainer === 'running'/);
	assert.match(manager, /\['start', '--attach', containerName\(recipeId\)\]/);
	assert.match(manager, /existingContainer === 'stopped'\s*\?/);
	assert.match(manager, /this\.starting\.get\(recipeId\)/);
	assert.match(manager, /await this\.starting\.get\(recipeId\)/);
	assert.doesNotMatch(manager, /'--replace'/);
});

test('active recipe intent survives backend shutdown and restores through the same command path', () => {
	assert.match(daemon, /const desired = activeRecipes\(\)/);
	assert.match(
		daemon,
		/await chelysControl\.execute\(\{ method: 'recipes\.run'/,
	);
	assert.match(daemon, /saveActiveRecipes\(desired\)/);
});

test('Tauri tray mode hides a window and only intercepts close with a tray available', () => {
	assert.match(tauri, /CloseRequested\s*\{ api, \.\. \}/);
	assert.match(tauri, /tray_by_id\("main"\)\.is_some\(\)/);
	assert.match(tauri, /window\.hide\(\)\.is_ok\(\)/);
	assert.match(tauri, /api\.prevent_close\(\)/);
});

test('tray quit and exit-on-close share graceful backend shutdown', () => {
	const tray = fs.readFileSync(
		new URL('../../src-tauri/src/tray.rs', import.meta.url),
		'utf8',
	);
	const instance = fs.readFileSync(
		new URL('../../src-tauri/src/instance.rs', import.meta.url),
		'utf8',
	);
	assert.match(tray, /"quit" => app\.exit\(0\)/);
	assert.match(tauri, /api\.prevent_close\(\);\s*return;[\s\S]*?window\.app_handle\(\)\.exit\(0\)/);
	assert.match(tauri, /RunEvent::ExitRequested \{ api, \.\. \}[\s\S]*?instance::quit\(app, api\)/);
	const quit = instance.slice(instance.indexOf('pub fn quit('));
	assert.match(quit, /api\.prevent_exit\(\)/);
	assert.match(quit, /ExitState::Stopping/);
	assert.match(quit, /state\.recovery\.lock\(\)\.await/);
	assert.match(quit, /stop_backend\(&state\)\.await[\s\S]*?ExitState::Ready;\s*app\.exit\(0\)/);
	assert.doesNotMatch(quit, /OwnerMode/);
	assert.match(instance, /async fn recover_backend[\s\S]*?ExitState::Idle[\s\S]*?spawn_backend/);
	assert.match(instance, /async fn stop_backend[\s\S]*?"instance\.shutdown"[\s\S]*?if released \{ return Ok\(\(\)\); \}/);
	assert.match(instance, /async fn instance_restart[\s\S]*?stop_backend\(&state\)\.await\?/);
});

test('daemon shutdown disconnects control clients after stopping managed processes', () => {
	assert.match(daemon, /await stopAllProcesses\(\)[\s\S]*?client\.terminate\(\)[\s\S]*?local\.close\(resolve\)[\s\S]*?socket\.destroy\(\)/);
	assert.match(daemon, /if \(closing\) throw new Error\('Chelys is shutting down'\)/);
});
