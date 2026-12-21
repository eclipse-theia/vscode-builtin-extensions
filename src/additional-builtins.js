/********************************************************************************
 * Copyright (C) 2026 EclipseSource and others.
 *
 * This program and the accompanying materials are made available under the
 * terms of the Eclipse Public License v. 2.0 which is available at
 * http://www.eclipse.org/legal/epl-2.0.
 *
 * This Source Code may also be made available under the following Secondary
 * Licenses when the conditions for such availability set forth in the Eclipse
 * Public License v. 2.0 are satisfied: GNU General Public License, version 2
 * with the GNU Classpath Exception which is available at
 * https://www.gnu.org/software/classpath/license.html.
 *
 * SPDX-License-Identifier: EPL-2.0 OR GPL-2.0 WITH Classpath-exception-2.0
 ********************************************************************************/

// @ts-check

/**
 * @file Additional, already packaged .vsix files from earlier releases of this repository that are
 * added as is (not rebuilt) to the published archive, e.g. for built-ins that VS Code removed but
 * that Theia still needs. They are downloaded into `dist/` by `get-external-builtins.js`.
 * Remove an entry once it is no longer needed.
 */

/**
 * @typedef {object} AdditionalBuiltin
 * @property {string} id `publisher.name` of the extension
 * @property {string} version version of the extension in the .vsix
 * @property {string} url download URL of the .vsix
 * @property {string} sha256 expected SHA-256 checksum of the downloaded .vsix
 * @property {string} note reason for including it, added to the release notes
 */

/** @type {AdditionalBuiltin[]} */
const additionalBuiltins = [
    {
        // VS Code 1.146 moved the media preview into the workbench, so it is no longer a built-in extension.
        // Without it, Theia has no audio and video preview and no image diff in the SCM view.
        id: 'vscode.media-preview',
        version: '1.108.2',
        url: 'https://github.com/eclipse-theia/vscode-builtin-extensions/releases/download/1.108.2/vscode.media-preview.vsix',
        sha256: 'd92238c1ac3e4167e77373d7215d9262b8a7a9adc60038f195ca32eda4daf75c',
        note: 'is the unchanged 1.108.2 version and is included temporarily, because VS Code 1.146 moved the media preview into the workbench'
    }
];

/**
 * @returns {string} a release notes section about the additional built-ins (empty if there are none)
 */
function additionalBuiltinsReleaseNotes() {
    if (additionalBuiltins.length === 0) {
        return '';
    }
    return [
        'Additional built-ins (added as is from earlier releases, not rebuilt):',
        ...additionalBuiltins.map(ext => `- \`${ext.id}.vsix\` ${ext.note}.`)
    ].join('\n');
}

module.exports = { additionalBuiltins, additionalBuiltinsReleaseNotes };
