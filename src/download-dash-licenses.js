/********************************************************************************
 * Copyright (C) 2026 STMicroelectronics and others.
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
 * Downloads the dash-licenses JAR to `dash-licenses.jar` in the repository root.
 *
 * The old Nexus 2 download URL no longer resolves after repo.eclipse.org's Nexus 3 upgrade, so we
 * fetch the JAR from the Nexus 3 snapshots repo (same approach as in the main Theia repo). We pin to
 * 1.1.1-SNAPSHOT because 1.0.2 / 1.1.0 misclassify workspace packages (link:true with no version) as
 * restricted, and VS Code's extensions/pnpm-lock.yaml contains such workspace packages.
 *
 * See:
 *   - https://github.com/eclipse-dash/nodejs-wrapper/issues/7
 *   - https://github.com/eclipse-dash/dash-licenses/issues/534
 */

const fs = require('fs');
const fetch = require('node-fetch');
const { root } = require('./paths.js');

const SNAPSHOT_BASE =
    'https://repo.eclipse.org/repository/dash-maven2-snapshots/org/eclipse/dash/org.eclipse.dash.licenses/1.1.1-SNAPSHOT';
const JAR_PATH = root('dash-licenses.jar');

main().catch(err => {
    console.error(err);
    process.exit(1);
});

async function main() {
    const metadata = (await httpGet(`${SNAPSHOT_BASE}/maven-metadata.xml`)).toString('utf8');
    const versions = [...metadata.matchAll(/<value>(1\.1\.1-[^<]+)<\/value>/g)].map(m => m[1]);
    if (versions.length === 0) {
        throw new Error('Could not resolve dash-licenses snapshot version from maven-metadata.xml');
    }
    const version = versions[versions.length - 1];
    console.info(`Downloading dash-licenses ${version}...`);
    const jar = await httpGet(`${SNAPSHOT_BASE}/org.eclipse.dash.licenses-${version}.jar`);
    if (jar.length < 1_000_000) {
        throw new Error(`Downloaded JAR looks invalid (${jar.length} bytes)`);
    }
    fs.writeFileSync(JAR_PATH, jar);
    console.info(`Wrote ${JAR_PATH} (${jar.length} bytes)`);
}

/**
 * @param {string} url
 * @returns {Promise<Buffer>}
 */
async function httpGet(url) {
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(`GET ${url} failed: HTTP ${response.status}`);
    }
    return response.buffer();
}
