/********************************************************************************
 * Copyright (C) 2020 Ericsson and others.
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
 * version-related utility functions
 */
const {default : fetch} = require('node-fetch');
const fs = require('fs')
const { root, vscode } = require('./paths.js');

const OPEN_VSX_ORG_URL = 'https://open-vsx.org'

async function resolveVscodeVersion() {
    const { version = '0.0.1' } = JSON.parse(await fs.promises.readFile(vscode('package.json'), 'utf-8'));
    return version;
}

/**
 * Returns the version under which the built-ins are packaged and released.
 *
 * This is the version of the VS Code submodule, unless the `version` field in the `package.json`
 * of this repository sets a newer patch version of the same VS Code minor version. This allows to
 * release fixes of the packaging (e.g. 1.146.1) without a corresponding VS Code release.
 *
 * @returns {string}
 */
function resolveBuiltinsVersion() {
    const vscodeVersion = JSON.parse(fs.readFileSync(vscode('package.json'), 'utf-8')).version;
    const { version } = JSON.parse(fs.readFileSync(root('package.json'), 'utf-8'));
    if (!version) {
        return vscodeVersion;
    }
    const [major, minor, patch] = version.split('.').map(Number);
    const [vscodeMajor, vscodeMinor, vscodePatch] = vscodeVersion.split('.').map(Number);
    if (major !== vscodeMajor || minor !== vscodeMinor || patch < vscodePatch) {
        throw new Error(`The version ${version} in package.json does not match VS Code ${vscodeVersion}. ` +
            'It must be a patch version of the same VS Code minor version that is not lower than the VS Code version. ' +
            'Remove it (or update it) when updating VS Code.');
    }
    return version;
}

/**
 * Returns whether an extension is already published on the currently
 * set registry (default: https://open-vsx.org)
 */
async function isPublished(version, extension, namespace = 'vscode') {
    try {
        const registry = process.env.OVSX_REGISTRY_URL ? process.env.OVSX_REGISTRY_URL : OPEN_VSX_ORG_URL;
        let url = `${registry}/api/${namespace}/${extension}`;
        if (version) { url += "/" + version; }
        const response = await fetch(url);
        return response.ok;
    } catch (e) {
        console.log(e);
        return false;
    }
}

module.exports = { isPublished, resolveVscodeVersion, resolveBuiltinsVersion, OPEN_VSX_ORG_URL };
