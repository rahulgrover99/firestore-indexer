import * as assert from 'assert';
import * as vscode from 'vscode';

suite('Extension Test Suite', () => {
    vscode.window.showInformationMessage('Start all tests.');

    test('Extension should be present', () => {
        assert.ok(vscode.extensions.getExtension('firestore-indexer.firestore-indexer'));
    });

    test('Extension should activate', async () => {
        const extension = vscode.extensions.getExtension('firestore-indexer.firestore-indexer');
        if (extension) {
            await extension.activate();
            assert.strictEqual(extension.isActive, true);
        }
    });

    test('Should register suggestIndexes command', async () => {
        const commands = await vscode.commands.getCommands();
        assert.ok(commands.includes('firestore-indexer.suggestIndexes'));
    });
});
