# Publishing VS Code built-in Extensions for a given VS Code Version

Publishing the VS Code built-in extensions for a given release of VS Code entails multiple steps (in order)

1. Perform IP-checks with the Eclipse foundation for the extensions included in the VS Code repo ("builtin")
2. Perform IP-checks with the Eclipse foundation for each extension that is included with VS Code, but with source in a different location ("external")
3. Build and test & package the built-ins with the latest Theia version
4. Publish the extensions from the VS Code repo to open-vsx.org

## IP checks for VS Code built-ins

To prepare for the IP checks, you'll have to perform the setup steps from [Building.md](./Building.md#setup). Now we need
to first run the [dash-licenses](https://github.com/eclipse/dash-licenses) tool to check the dependencies of the built-in
extensions for compatibility with the Theia license. There are a couple of package scripts helping with this: the following sequence downloads the dash-licenses jar to the current directory and then runs the `dash-licenses` for all relevant extensions in the `vscode/extensions` directory.

    npm run download:dash-licenses
    npm run ip-check:builtin 

This will run the dash-licenses tool on the production dependencies of all extensions we package from the VS Code repo (devDependencies are not distributed; pass `--full` to check the complete lock file). To automatically open issues with the Eclipse [IP-issue tracker](https://gitlab.eclipse.org/eclipsefdn/emo-team/iplab), you can pass a `--token` parameter to the `ip-check:builtin` script. The token is described [in the dash-licenses README](https://github.com/eclipse/dash-licenses?tab=readme-ov-file#automatic-ip-team-review-requests).

    npm run ip-check:builtin -- --token <your gitlab token>

Any issues will show up as opened by you (or the account owning the token) at <https://gitlab.eclipse.org/eclipsefdn/emo-team/iplab>. In general, it's a good idea to wait for the
IP tickets to be closed before publishing the built-in. Technically, this restriction applies to publishing the built-ins as part of an Eclipse project artifact like Theia IDE.
Now it's time to open an ip-ticket for the source of the VS Code built-ins themselves.

Generate a source zip of the extensions folder. You can use a package script that will prune test extensions and test folders from the source:

    npm run archive:builtin

This will `git clean` all extension directories and generate a zip file named like so: `vscode-builtins-<version>.src.zip`

Open an issue that looks like this: <https://gitlab.eclipse.org/eclipsefdn/emo-team/iplab/-/issues/11676>. Use the template "vet third party" on the new issue and fill in the template link in the example issue. Attach the source file generated in step one as "source". Since there is no real "clearlydefined id" for the built-ins, we set the title of the issue to `project/ecd.theia/-/vscode-builtin-extensions/<VS Code version>`

## IP checks for external VS Code built-ins

We now have to perform the IP checks for the "external builtins". These are extensions which are not developed as part of the VS Code repository, but which are still included as part of the VS Code product. See [Building.md](./Building.md#external-built-in-extensions) for more details on what external built-ins are.

First, fetch the external built-in repositories (if not yet done):

    npm run get-external-builtins

We now have to run the checks for the dependencies of those extensions:

    npm run ip-check:external -- --token <your gitlab token>

Again, this will open issues with the Eclipse IP issue tracker. Once this is done, it's time to open an ip-check issue for the content of each of the external built ins.
For extensions from github, it's usually enough to open a "vet third party" issue with just the project in the details, like this one: <https://gitlab.eclipse.org/eclipsefdn/emo-team/iplab/-/issues/14430>. The title should be the "clearlydefined" id of the form `git/github/<github org>/<project>/v<version>`. The IP-check bot is usually able to download the source from the github release page on its own. In the issue template, just fill in the "project" field.
If the IP-check bot cannot figure out the source (it will ask for source in a comment on the issue), you can zip up the source of all external built-ins into files of the form `<publisher>.<name>-<version>.src.zip>` with a package script:

    npm run archive:external

You can then drag the relevant zip into the gitlab issue.

## Produce the VS Code built-ins

Building and packaging the built-ins is described in [Building.md](./Building.md).

## Publish built-in extensions as VSIX archive

As an alternative to publishing on open-vsx.org, you can compress all packaged `.vsix` files into a single `tar.gz` archive for self-hosting (e.g., on GitHub Releases).

To create an archive using GitHub Actions, use the `Publish VS Code Extensions` workflow and select `archive` as the publish target.
This will build and package all extensions (including external builtins), and create a `vscode-builtin-extensions-<version>.tar.gz` archive that can be downloaded from the workflow artifacts.

Alternatively, you can create the archive locally (e.g. for testing):

    npm run package-vsix
    npm run get-external-builtins
    npm run compress-vsix

This creates a `vscode-builtin-extensions-<version>.tar.gz` file in the repository root containing all `.vsix` files from `dist/`.

## Patch releases

The built-ins are released under the version of the `vscode` submodule. To release a fix of the build or packaging without a new VS Code version (e.g. 1.146.1 built from VS Code 1.146.0), set the `version` field in the `package.json` of this repository to the new patch version. It is used for the `.vsix` files, the archive name and the GitHub release, and the release notes name the VS Code version it is built from.
The packaging fails if the `version` is not a patch version of the current VS Code minor version, so remove it (or update it) when updating VS Code.

## Testing

This section assumes you have a local clone of the [main Theia repo](https://github.com/eclipse-theia/theia). Please refer to the Theia documentation for instructions on how to build and
run Theia. Some built-ins may refuse to run if the VS Code API version reported by Theia is lower that what they require. If Theia's default API version has not been updated yet, you can
force a newer version by either setting the `VSCODE_API_VERSION` environment variable or by passing the option `--vscode-api-version <major>.<minor>.<patch>`

To test this quickly, you can either serve the archive locally or upload it to GitHub first:

A. Serving the archive locally, execute this in the root directory:

    python3 -m http.server 8080

Update the theiaPlugin url to the local archive URL in the main `package.json` in the theia repo, e.g.:

    "theiaPlugins": {
        "vscode-builtin-extensions": "http://localhost:8080/vscode-builtin-extensions-1.108.2.tar.gz",
        ...
    }

Replace `<filename>` with the actual archive name (e.g., `vscode-builtin-extensions-1.108.2.tar.gz`).

B. Using a GitHub draft release

Alternatively, draft or pre GH release and upload the tar.gz file.
Then, update the theiaPlugin url to the new version in the main `package.json` in the theia repo, e.g.:

    "theiaPlugins": {
        "vscode-builtin-extensions": "https://github.com/eclipse-theia/vscode-builtin-extensions/releases/download/1.104.0/vscode-builtin-extensions-1.104.0.tar.gz",
        ...
    }

Then, build the example, download the plugins and start Theia:

    npm ci && npm run build
    rm -rf plugins
    npm run download:plugins
    npm run start:browser OR npm run start:electron

Test plan:

- [ ] In case of browser example: Connect to `localhost:3000` with a browser
- [ ] Observe backend log for new exceptions, specially during activation of builtin extensions
- [ ] quick TypeScript test
- [ ] quick JSON test
- [ ] quick git test
- [ ] Submit PR for current builtins versions for review and merge.

File issues for problems found. Some problems may require changing how we build or package, in which case a fix would be made on `vscode-builtin-extensions` as part of the ongoing release PR. If the issue is with the upstream Theia repo, we open the issue there.

Once you are confident that the new set of builtins do not have obvious issues, you can proceed with publishing them to `open-vsx.org`. It's ok if there are issues that will later be fixed in Theia - older version of the builtin can be temporarily used instead in most cases.

Now it's time to open a PR against master. The convention is to create a branch that is named after the version of VS Code wer're using:

    git checkout -b <major>.<minor>.<patch>  # replace the version here with the VS Code version, for example "1.88.1" 

Now commit all changes you had to make to get the built-ins to correctly build, **including the `vscode` folder**. Adding `vscode` will update the submodule configuration n this repo to
check out the correct version of VS Code upon `git submodule update`. The convention is to make a single commit named `changes for builtins v<major>.<minor>.<patch>`. Open a PR and have it reviewed as usual.

## Publishing to openvsx.org

> [!IMPORTANT]
> **Before publishing to open-vsx, all issues opened in [internal](#ip-checks-for-vs-code-built-ins) and [external](#ip-checks-for-external-vs-code-built-ins) should be closed.**
> Please work with the Eclipse Foundation staff and the Theia community if there are problems!

Publishing is done using GitHub Actions. In the vscode-builtin-extensions repo, a publish token for open-vsx.org has been set, that can be used to publish under the identity of the openvsx publish bot.

On any pull request and push to the `master` branch, the `Build VS Code Extensions` workflow will build and package all VS Code extensions to ensure that the build scripts still work as expected.

To publish, use the `Publish VS Code Extensions` workflow and select `open-vsx` as the publish target. This will build the extensions, create the extension pack, and publish everything to open-vsx.org.
