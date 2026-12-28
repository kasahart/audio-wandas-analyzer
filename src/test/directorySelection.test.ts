import test from 'node:test';
import assert from 'node:assert/strict';
import type { DirectoryTreeNode } from '../shared/analysis/analysisTypes';
import {
    collectAudioFilePaths,
    diffSelectedAudioFilePaths,
    sanitizeSelectedAudioFilePaths,
} from '../shared/utils/directorySelection';

const TREE: DirectoryTreeNode[] = [
    {
        type: 'directory',
        name: 'set-a',
        relativePath: 'set-a',
        children: [
            {
                type: 'file',
                name: 'kick.wav',
                relativePath: 'set-a/kick.wav',
                filePath: '/tmp/set-a/kick.wav',
            },
            {
                type: 'directory',
                name: 'nested',
                relativePath: 'set-a/nested',
                children: [
                    {
                        type: 'file',
                        name: 'snare.flac',
                        relativePath: 'set-a/nested/snare.flac',
                        filePath: '/tmp/set-a/nested/snare.flac',
                    },
                ],
            },
        ],
    },
    {
        type: 'file',
        name: 'ambient.ogg',
        relativePath: 'ambient.ogg',
        filePath: '/tmp/ambient.ogg',
    },
];

test('collectAudioFilePaths flattens supported files in tree order', () => {
    assert.deepEqual(collectAudioFilePaths(TREE), [
        '/tmp/set-a/kick.wav',
        '/tmp/set-a/nested/snare.flac',
        '/tmp/ambient.ogg',
    ]);
});

test('sanitizeSelectedAudioFilePaths keeps only files present in the tree and removes duplicates', () => {
    assert.deepEqual(
        sanitizeSelectedAudioFilePaths(TREE, [
            '/tmp/missing.wav',
            '/tmp/set-a/nested/snare.flac',
            '/tmp/set-a/nested/snare.flac',
            '/tmp/ambient.ogg',
        ]),
        [
            '/tmp/set-a/nested/snare.flac',
            '/tmp/ambient.ogg',
        ],
    );
});

test('diffSelectedAudioFilePaths returns only newly added and removed file paths', () => {
    assert.deepEqual(
        diffSelectedAudioFilePaths(
            ['/tmp/set-a/kick.wav', '/tmp/ambient.ogg'],
            ['/tmp/ambient.ogg', '/tmp/set-a/nested/snare.flac'],
        ),
        {
            addedFilePaths: ['/tmp/set-a/nested/snare.flac'],
            removedFilePaths: ['/tmp/set-a/kick.wav'],
        },
    );
});

test('ordered selection keeps insertion order and one membership rule across removal and re-addition', async () => {
    const { OrderedSelection } = await import('../shared/utils/directorySelection');
    const selected = new OrderedSelection();
    const livePaths = selected.paths;
    selected.add('a'); selected.add('b'); selected.add('a');
    selected.remove('a'); selected.add('a');
    assert.deepEqual(livePaths, ['b', 'a']);
    assert.equal(selected.has('a'), true);
    selected.clear();
    assert.equal(selected.has('a'), false);
    assert.deepEqual(livePaths, []);
});
