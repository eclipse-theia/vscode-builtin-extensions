/********************************************************************************
 * Copyright (C) 2019 Ericsson and others.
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
 * @file Package individual built-in VS Code extensions in .vsix packages.
 * It's assumed that the vscode git submodule has already been updated
 * and the wanted commit/tag checked-out, before the start of packaging.
 */

/** */
const fs = require('fs-extra');
const os = require('os');
const yargs = require('yargs');
const capitalize = require('capitalize');
const path = require('path');
const { dist, extensions, vscode, vscodeExtensions } = require('./paths.js');
const { resolveBuiltinsVersion, resolveVscodeVersion, isPublished } = require('./version');
const vsce = require('@vscode/vsce');

const { force } = yargs.option('force', {
    description: 'package extensions even if found to be already published',
    boolean: true,
    default: false
}).argv;

// extensions we do not want to package/publish, that
// would otherwise be
const to_skip = new Set();
to_skip.add('microsoft-authentication');
// not part of the published built-ins (its source is not included in the IP review, see archive-source.js)
to_skip.add('prompt-basics');

const repository = {
    type: 'git',
    url: 'https://github.com/eclipse-theia/vscode-builtin-extensions'
};

(async () => {
    // compute the version based on the current vscode git submodule commit checked-out (see resolveBuiltinsVersion)
    let version = resolveBuiltinsVersion();
    console.log(`Packaging builtins from VS Code version ${await resolveVscodeVersion()} as version: ${version}\n`);

    const result = [];

    // typescript-language-features ext needs "extensions/node_modules" content
    // and a bit of massaging to work as standalone .vsix, so that the TS LS will
    // be packaged-along and available to the extension at runtime.
    // Basically we replace this:
    //      "vscode.typescript-language-features",["..","node_modules"]
    // with this:
    //      "vscode.typescript-language-features",[".","deps"]
    // const extensionsNodeModulesPath = extensions('node_modules');
    // const tsLangFeaturesNMPath = extensions('typescript-language-features');
    if (fs.existsSync(extensions('node_modules')) && fs.existsSync(extensions('typescript-language-features'))) {
        await fs.copy(extensions('node_modules'), extensions('typescript-language-features', 'deps'));
        console.log('Copying node_modules under typescript-language-features');
        const extensionJs = extensions('typescript-language-features', 'dist', 'extension.js');
        const original = '"vscode.typescript-language-features",["..","node_modules"]';
        const patched = '"vscode.typescript-language-features",[".","deps"]';
        const extensionJsContent = fs.readFileSync(extensionJs, 'utf-8');
        if (extensionJsContent.includes(original)) {
            console.log('TS language compiled extension is original - patching');
            fs.writeFileSync(extensionJs, extensionJsContent.replace(original, patched), 'utf-8');
        } else {
            console.log('TS language extension is already patched')
        }
    }

    // html-language-features needs typescript from root node_modules. copying it to the server's
    // node_modules lets it survive vsix packaging
    if (fs.existsSync(extensions('node_modules')) && fs.existsSync(extensions('html-language-features'))) {
        await fs.copy(extensions('node_modules'), extensions('html-language-features', 'server', 'node_modules'));
    }

    applySourcePatches();

    if (!fs.existsSync(dist())) {
        await fs.mkdir(dist());
    }

    for (const extension of fs.readdirSync(extensions())) {
        if (to_skip.has(extension)) {
            console.log(`  (skipping extension ${extension} as per configuration`);
            continue;
        }

        // is this extension/version already published?
        try {
            let published = await isPublished(version, extension);
            if (published && !force) {
                console.log(`  (skipping already published extension: ${extension} : v${version})`)
                continue;
            }
        } catch (e) {
            console.log('error: ' + e);
            continue;
        }

        const extDisplayName = capitalize.words(extension.replace('-', ' ')) + " (built-in)"
        const pckPath = extensions(extension, 'package.json');
        const nlsPath = extensions(extension, 'package.nls.json');
        const readmePath = extensions(extension, 'README.md');
        const readmeContent = genReadme(extension);

        if (!fs.existsSync(pckPath)) {
            continue;
        }

        const originalContent = fs.readFileSync(pckPath, 'utf-8');
        const pck = JSON.parse(originalContent);
        const nlsContent = fs.readFileSync(nlsPath, 'utf-8');
        const nls = JSON.parse(nlsContent);

        // note: do change pck.publisher - it's part of the key used to
        // lookup extensions, and so changing it may prevent dependent extensions
        // from finding it
        pck.displayName = nls.displayName ? nls.displayName + " (built-in)" : extDisplayName;
        pck.description = nls.description || "Built-in extension that adds (potentially basic) support for " + capitalize(pck.name);
        pck.keywords = ["Built-in"];
        pck.repository = repository;
        pck.version = version;
        pck.license = 'SEE LICENSE IN LICENSE-vscode.txt';
        const engine = pck.engines.vscode;
        // Correct invalid semantic engine version
        if (typeof (engine) === 'string') {
            pck.engines.vscode = engine.replace('x', '0');
        }

        // Prevent 'vsce' packaging errors by removing the specified icon if it does not exist.
        // When an icon is not provided a default icon will be applied by the registry.
        const icon = pck.icon;
        if (icon) {
            const iconPath = extensions(extension, icon);
            if (!fs.existsSync(iconPath)) {
                delete pck.icon;
            }
        }

        // avoid having vsce run scripts during packaging, such as "vscode-prepublish"
        pck.scripts = {};

        declarePackagedNodeModules(extension, pck);

        const extLicense = extensions(extension, 'LICENSE-vscode.txt');
        const vsixFilename = `${pck.publisher}.${pck.name}.vsix`;
        console.log(`packaging vsix: ${vsixFilename}`);
        try {
            fs.writeFileSync(pckPath, JSON.stringify(pck, undefined, 2), 'utf-8');
            fs.writeFileSync(readmePath, readmeContent, 'utf-8');
            fs.copyFileSync(vscode('LICENSE.txt'), extLicense);
            // await run(vsce, ['package', '--yarn', '-o', dist()], extensions(extension));
            await vsce.createVSIX({
                'cwd': extensions(extension),
                'packagePath': dist(vsixFilename),
                'useYarn': false,
                'allowStarActivation': true
            });
            result.push(`successfully packaged: ${vsixFilename}`);
        } catch (e) {
            result.push(`failed to package: ${vsixFilename}`);
            if (e) {
                console.error(e)
            };
        } finally {
            fs.writeFileSync(pckPath, originalContent, 'utf-8');
            fs.removeSync(readmePath);
            fs.removeSync(extLicense);
        }
    }

    console.log(result.join(os.EOL));
})();

/**
 * Patches of files of the built extensions (including their packaged `node_modules`), applied before packaging.
 * A patch fails the packaging if a file contains neither the original nor the patched content, so that
 * changes of the patched files in a new VS Code version are noticed.
 *
 * @type {{ extension: string, file: string[], description: string, original: string, patched: string }[]}
 */
const sourcePatches = [
    {
        // VS Code builds the native binding of @vscode/fs-copyfile per platform, but we package
        // platform-independent .vsix files without it. On macOS, the module requires the binding at load time,
        // so `vscode.git` fails to activate. Fall back to `node:fs` (as on Linux and Windows) if the binding
        // cannot be loaded. `isMacOS` is only used by `cp.js` to choose the native implementation.
        extension: 'git',
        file: ['node_modules', '@vscode', 'fs-copyfile', 'lib', 'native.js'],
        description: '@vscode/fs-copyfile: fall back to node:fs if the native binding is not available',
        original: `export const isMacOS = process.platform === 'darwin';
let binding;
if (isMacOS) {
    try {
        binding = require('../build/Release/vscode_fs.node');
    }
    catch {
        binding = require('../build/Debug/vscode_fs.node');
    }
}
`,
        patched: `// patched by vscode-builtin-extensions: the native binding is not packaged, fall back to node:fs if it cannot be loaded
let binding;
if (process.platform === 'darwin') {
    for (const bindingPath of ['../build/Release/vscode_fs.node', '../build/Debug/vscode_fs.node']) {
        try {
            binding = require(bindingPath);
            break;
        }
        catch {
            // try the next path or fall back to node:fs
        }
    }
}
export const isMacOS = binding !== undefined;
`
    }
];

function applySourcePatches() {
    for (const { extension, file, description, original, patched } of sourcePatches) {
        const filePath = extensions(extension, ...file);
        if (!fs.existsSync(extensions(extension))) {
            continue;
        }
        if (!fs.existsSync(filePath)) {
            throw new Error(`Cannot apply patch '${description}': ${filePath} does not exist`);
        }
        const content = fs.readFileSync(filePath, 'utf-8');
        if (content.includes(patched)) {
            console.log(`Already patched: ${description}`);
        } else if (content.includes(original)) {
            fs.writeFileSync(filePath, content.replace(original, patched), 'utf-8');
            console.log(`Patched: ${description}`);
        } else {
            throw new Error(`Cannot apply patch '${description}': unexpected content of ${filePath}`);
        }
    }
}

/**
 * Since VS Code 1.146, extensions are bundled with esbuild and their packaged `package.json` has no
 * `dependencies` anymore. Some modules are kept external by esbuild and shipped in the extension's own
 * `node_modules` instead (e.g. `@vscode/fs-copyfile` for git). vsce runs `npm list --production` to
 * collect the files of `node_modules`, which fails for such packages ("extraneous"), so we declare
 * them as dependencies of the manifest we package and add their missing dependencies (e.g. the
 * build-time `node-addon-api` of `@vscode/fs-copyfile`) from the pnpm install in `vscode/extensions`.
 *
 * @param {string} extension the extension folder name
 * @param {any} pck the manifest that will be packaged
 */
function declarePackagedNodeModules(extension, pck) {
    const nodeModules = extensions(extension, 'node_modules');
    if (!fs.existsSync(nodeModules)) {
        return;
    }
    pck.dependencies = pck.dependencies || {};
    for (const name of listPackages(nodeModules)) {
        const depPck = fs.readJsonSync(path.join(nodeModules, name, 'package.json'));
        pck.dependencies[name] = depPck.version;
        addMissingDependencies(nodeModules, depPck);
    }
}

/**
 * @param {string} nodeModules a `node_modules` folder
 * @returns {string[]} the names of the packages (including scoped ones) in that folder
 */
function listPackages(nodeModules) {
    const result = [];
    for (const entry of fs.readdirSync(nodeModules)) {
        if (entry.startsWith('.')) {
            continue;
        }
        if (entry.startsWith('@')) {
            for (const scoped of fs.readdirSync(path.join(nodeModules, entry))) {
                result.push(`${entry}/${scoped}`);
            }
        } else {
            result.push(entry);
        }
    }
    return result.filter(name => fs.existsSync(path.join(nodeModules, name, 'package.json')));
}

/**
 * Copies the dependencies of `depPck` that are missing in `nodeModules` from the VS Code install (recursively).
 *
 * @param {string} nodeModules the extension's `node_modules` folder
 * @param {any} depPck the manifest of a package in that folder
 */
function addMissingDependencies(nodeModules, depPck) {
    for (const name of Object.keys(depPck.dependencies || {})) {
        const target = path.join(nodeModules, name);
        if (fs.existsSync(target)) {
            continue;
        }
        const source = [vscodeExtensions('node_modules', name), vscode('node_modules', name)].find(p => fs.existsSync(p));
        if (!source) {
            throw new Error(`Cannot find dependency ${name} of ${depPck.name} in the VS Code installation`);
        }
        console.log(`  adding missing dependency ${name} of ${depPck.name}`);
        fs.copySync(source, target, { dereference: true });
        addMissingDependencies(nodeModules, fs.readJsonSync(path.join(target, 'package.json')));
    }
}

// a very basic README to add to the extension to explain what it is
function genReadme(ext) {
    return `# Built-in extension: ${ext}

## Disclaimer

Microsoft does not endorse, build, test or publish this extension, nor are they involved with it in any other way. The only association is that they own the copyright of these extensions and the rest of vscode's [source code](https://github.com/microsoft/vscode/tree/main/extensions), which they released under the [MIT License](https://github.com/microsoft/vscode/blob/main/LICENSE.txt). A copy of the license is included in this extension. See LICENSE-vscode.txt

    "Original VS Code sources are Copyright (c) 2015 - present Microsoft Corporation."


## What is this extension? Do I need it?

TL;DR: If you are running \`VS Code\`, \`Code OSS\` or derived product built from the VS Code repository, such as [VSCodium](https://github.com/VSCodium/vscodium), you do not need to install this extension since it's already present - "built-in".

Built-in extensions are built-along and included in \`VS Code\` and \`Code OSS\`. In consequence they may be expected to be present and used by other extensions. They are part of the [vscode GitHub repository](https://github.com/microsoft/vscode/tree/main/) and generally contribute basic functionality such as textmate grammars, used for syntax-highlighting, for some of the most popular programming languages. In some cases, more substantial features are contributed through built-in extensions (e.g. Typescript, Markdown, git, ...). Please see the description above to learn what this specific extension does.

To learn more about built-in extensions, including how they are built and packaged, please see [vscode-builtin-extensions](https://github.com/eclipse-theia/vscode-builtin-extensions).

`;

}
