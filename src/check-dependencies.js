/********************************************************************************
 * Copyright (C) 2024 ST Microelectronics and others.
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

const { promises: fs } = require('fs');
const fetch = require('node-fetch');
const path = require('path');
const { glob } = require('glob');
const { rgPath } = require('@vscode/ripgrep');

const yargs = require('yargs');
const { inherits } = require('util');

const { token, dir, full } = yargs.option('token', {
    type: 'string',
}).option('dir', {
    type: 'string',
    demandOption: true
}).option('full', {
    type: 'boolean',
    default: false,
    description: 'check the complete pnpm lock file, including devDependencies and extensions we do not package'
}).argv;

/**
 * Workspace projects in vscode/extensions (paths relative to that folder) whose dependencies we do not
 * check, because we do not package them: the test extensions excluded by the VS Code build
 * (`excludedExtensions` in vscode/build/lib/extensions.ts), test workspaces, and the extensions
 * skipped in src/package-vsix.js.
 */
const UNPACKAGED_PNPM_PROJECTS = [
    'microsoft-authentication',
    'vscode-api-tests',
    'vscode-colorize-tests',
    'vscode-colorize-perf-tests',
    'vscode-test-resolver',
];

console.log(`processing ${dir}`);

checkDependencies();

async function checkDependencies() {
    const allFailed = new Set();
    // Lock files per extension (npm/yarn) or one shared pnpm lock file for the whole folder (VS Code >= 1.146).
    // extensions/copilot is a separate pnpm root, but it is not part of the built-ins we package.
    glob(`${dir}/{,*/}*(yarn.lock|package-lock.json|pnpm-lock.yaml)`, { ignore: [`${dir}/copilot/**`] }, async (err, files) => {
        const { execa } = await import('execa');
        if (err || files.length === 0) {
            console.error('\x1b[31mNo lock files found in ' + dir + ', nothing was checked. Did you install the dependencies?\x1b[0m');
            process.exitCode = 1;
            return;
        }

        if (token) {
            console.log('Automatically opening IP tickets');
        }

        let toolFailed = false;
        /** lock files for which dash-licenses reported content that needs review */
        const reviewNeeded = new Set();
        for (file of files) {
            console.log(`inspecting ${file}...`);
            // remove the summary of the previous run, so that we notice when dash-licenses did not run
            await fs.rm('summary.txt', { force: true });
            try {
                const javaArgs = ['-jar', 'dash-licenses.jar', '-summary', 'summary.txt'];
                if (token) {
                    javaArgs.push('-review', '-project',  'ecd.theia', '-token', token);
                }
                if (path.basename(file) === 'pnpm-lock.yaml' && !full) {
                    // pass the production dependencies of the packaged extensions as ClearlyDefined ids on stdin
                    const ids = await getPnpmProductionDependencies(path.dirname(file), execa);
                    console.log(`checking ${ids.length} production dependencies of the packaged extensions (use --full to check the complete lock file)`);
                    javaArgs.push('-');
                    await execa('java', javaArgs, { input: ids.join('\n') + '\n', stdout: 'inherit', stderr: 'inherit' });
                } else if (path.basename(file) === 'package-lock.json' && !full) {
                    const ids = await getNpmProductionDependencies(file);
                    console.log(`checking ${ids.length} production dependencies (use --full to check the complete lock file)`);
                    javaArgs.push('-');
                    await execa('java', javaArgs, { input: ids.join('\n') + '\n', stdout: 'inherit', stderr: 'inherit' });
                } else {
                    javaArgs.push(file);
                    await execa('java', javaArgs, { stdout: 'inherit', stderr: 'inherit' });
                }
                console.log('OK\n');
            } catch (e) {
                // dash-licenses exits with a non-zero code when content could not be verified, but also on errors (e.g. timeouts)
                console.log('\x1b[31mFailures\x1b[0m\n');
                reviewNeeded.add(file);
            }
            const summary = await fs.stat('summary.txt').catch(() => undefined);
            if (summary && summary.size === 0 && reviewNeeded.has(file)) {
                console.error(`\x1b[31mdash-licenses wrote an empty summary for ${file}: either it found content that needs review, or it failed (e.g. a network timeout, then just run it again). See its output above.\x1b[0m\n`);
                continue;
            }
            if (!summary) {
                console.error(`\x1b[31mdash-licenses did not produce a summary for ${file}. Is java installed and dash-licenses.jar valid (npm run download:dash-licenses)?\x1b[0m\n`);
                toolFailed = true;
                continue;
            }
    
            const cp = execa(rgPath, ['restricted', 'summary.txt']);
            try {
                const { stdout } = await cp;
                const lines = stdout.split(/\r?\n|\r|\n/g);
                lines.forEach(line => allFailed.add(line));
                console.log(stdout);
            } catch (e) {
                if (cp.exitCode !== 1) { // ripgrep returns 1 for "no matches found"
                    console.error(e);
                }
            }
        }
    
        if (toolFailed) {
            console.log('\x1b[31mIP check incomplete: dash-licenses failed to run for some lock files (see above)\x1b[0m');
            process.exitCode = 1;
        }
        if (allFailed.size > 0) {
            console.log('\x1b[31mIPCheck failed for:\x1b[0m');
            for (line of allFailed) {
                console.log(line);
            }
        }
        if (reviewNeeded.size > 0) {
            console.log('\x1b[31mdash-licenses reported content that needs review, or failed, for:\x1b[0m');
            reviewNeeded.forEach(f => console.log(f));
            process.exitCode = 1;
        }
        if (allFailed.size === 0 && reviewNeeded.size === 0 && !toolFailed) {
            console.log('IP check OK');
        }
    });
    
}

/**
 * Collects the production dependencies (transitively) of the packaged extensions in a pnpm workspace,
 * as ClearlyDefined ids (`npm/npmjs/<scope or ->/<name>/<version>`). Leaves out devDependencies,
 * the projects in {@link UNPACKAGED_PNPM_PROJECTS}, test workspaces, and workspace links and local
 * `file:` packages, which are part of the VS Code sources.
 *
 * @param {string} workspaceDir folder with the pnpm-workspace.yaml and pnpm-lock.yaml
 * @param {any} execa
 * @returns {Promise<string[]>}
 */
async function getPnpmProductionDependencies(workspaceDir, execa) {
    const { stdout } = await execa('pnpm', ['list', '--recursive', '--prod', '--depth', 'Infinity', '--json'], { cwd: workspaceDir, maxBuffer: 512 * 1024 * 1024 });
    /** @type {any[]} */
    const projects = JSON.parse(stdout);
    const root = path.resolve(workspaceDir);
    const ids = new Set();
    const visit = (/** @type {Record<string, any> | undefined} */ deps) => {
        for (const dep of Object.values(deps || {})) {
            const version = String(dep.version);
            if (version.startsWith('link:') || version.startsWith('file:')) {
                continue;
            }
            const [scope, name] = dep.from.startsWith('@') ? dep.from.split('/') : ['-', dep.from];
            const id = `npm/npmjs/${scope}/${name}/${version}`;
            if (!ids.has(id)) {
                ids.add(id);
                visit(dep.dependencies);
            }
        }
    };
    for (const project of projects) {
        const relative = path.relative(root, project.path).split(path.sep).join('/');
        if (UNPACKAGED_PNPM_PROJECTS.includes(relative) || relative.split('/').includes('test-workspace')) {
            console.log(`  skipping dependencies of ${relative} (not packaged)`);
            continue;
        }
        visit(project.dependencies);
        visit(project.optionalDependencies);
    }
    return [...ids].sort();
}

/**
 * Collects the production dependencies from an npm lock file (lockfileVersion 2 or 3) as ClearlyDefined
 * ids. Leaves out devDependencies (`"dev": true`) and linked local packages.
 *
 * @param {string} lockFile path to the package-lock.json
 * @returns {Promise<string[]>}
 */
async function getNpmProductionDependencies(lockFile) {
    const lock = JSON.parse(await fs.readFile(lockFile, 'utf8'));
    if (!lock.packages) {
        throw new Error(`${lockFile} has no "packages" section (lockfileVersion ${lock.lockfileVersion}); use --full`);
    }
    const ids = new Set();
    for (const [key, entry] of Object.entries(lock.packages)) {
        if (!key || entry.dev || entry.link || !entry.version || !key.includes('node_modules/')) {
            continue;
        }
        const name = entry.name || key.substring(key.lastIndexOf('node_modules/') + 'node_modules/'.length);
        const [scope, pkg] = name.startsWith('@') ? name.split('/') : ['-', name];
        ids.add(`npm/npmjs/${scope}/${pkg}/${entry.version}`);
    }
    return [...ids].sort();
}
