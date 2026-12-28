import fs from "fs/promises";
import os from "os";
import path from "path";
import { runPromise } from "socket-function/src/runPromise";
import { expandHome } from "../helpers/paths";
import { spawnPromise } from "../helpers/spawn";
import { buildManifest, formatManifest, MANIFEST_NAME, normalizeContent, SIGNATURE_NAME, SIGN_NAMESPACE } from "./manifest";
import { verifySSHSIG } from "./sshsig";
import { revokedKeysInRepo } from "../authorizedKeys/unrevoke";
import { restoreRepoSecret, saveRepoSecret } from "../authorizedKeys/localKeysRepo";
import { findKeyProblems, normalizeKeys } from "../authorizedKeys/authorizedKeys";

// A hardware backed key is the entire point. A key sitting on disk is compromised the moment the
// machine is, and then the signature proves nothing, so this is what we make when asked to make one.
export const DEFAULT_KEY_TYPE = "ed25519-sk";
export const DEFAULT_KEY_PATH = "~/.ssh/signfiles_ed25519_sk";
const SIGNING_SECRET_NAME = "signfiles_ed25519_sk";
const MAX_ERROR_BODY_LENGTH = 500;

/** runPromise takes a command line rather than an argument list, so anything holding a path has to
    survive the shell. Double quotes work on both cmd and posix shells. */
function quote(value: string) {
    return `"${value}"`;
}

async function pathExists(filePath: string) {
    try {
        await fs.access(filePath);
        return true;
    } catch (e) {
        return false;
    }
}

/** These files only work together with the security key itself. Losing them still means signing as somebody new, which every machine holds back for a day, so they are kept in the keys repo too. The public half goes first, so a saved key always has it. */
async function saveDefaultKey(keyPath: string) {
    await saveRepoSecret({ name: `${SIGNING_SECRET_NAME}.pub`, contents: await fs.readFile(`${keyPath}.pub`, "utf8") });
    await saveRepoSecret({ name: SIGNING_SECRET_NAME, contents: await fs.readFile(keyPath, "utf8") });
}

/** Creating this needs the security key plugged in, and a touch. */
async function ensureDefaultKey() {
    let keyPath = expandHome(DEFAULT_KEY_PATH);
    if (await pathExists(keyPath)) {
        await saveDefaultKey(keyPath);
        return keyPath;
    }
    if (await restoreRepoSecret({ name: SIGNING_SECRET_NAME, filePath: keyPath })) {
        await restoreRepoSecret({ name: `${SIGNING_SECRET_NAME}.pub`, filePath: `${keyPath}.pub` });
        return keyPath;
    }
    console.log(`No signing key at ${keyPath}, creating an ${DEFAULT_KEY_TYPE} one.`);
    console.log(`Plug your security key in - you will be asked to touch it.`);
    await fs.mkdir(path.dirname(keyPath), { recursive: true, mode: 0o700 });
    await runPromise(`ssh-keygen -t ${DEFAULT_KEY_TYPE} -f ${quote(keyPath)} -N "" -C signfiles`);
    await saveDefaultKey(keyPath);
    return keyPath;
}

/** The public key in the form the daemon reports it, so what is printed here can be compared
    against what arrives on Discord. */
async function publicKeyOf(keyPath: string) {
    let contents = await fs.readFile(`${keyPath}.pub`, "utf8");
    let [keyType, keyBody] = contents.trim().split(/\s+/);
    if (!keyType || !keyBody) {
        throw new Error(`Expected a public key in ${keyPath}.pub, was ${contents.slice(0, MAX_ERROR_BODY_LENGTH)}`);
    }
    return `${keyType} ${keyBody}`;
}

/** A keys repo has rules the rest of this cannot enforce afterwards, so they are enforced before it
    is signed. Signing anything that is not a keys repo is none of this function's business. */
async function refuseUnusableKeys(repoPath: string) {
    let authorizedPath = path.join(repoPath, "authorized_keys");
    if (!await pathExists(authorizedPath)) {
        return;
    }
    let problems = findKeyProblems(normalizeKeys(await fs.readFile(authorizedPath, "utf8")));
    if (!problems.length) {
        return;
    }
    throw new Error(
        `Expected every key in ${authorizedPath} to be restricted and to belong to one person,`
        + ` found ${problems.length} problem(s):\n`
        + problems.map(problem => `  - ${problem}`).join("\n")
        + `\n\nEvery key needs a from= naming the addresses it may be used from, and no two keys may`
        + `\nname the same ones. Revoking a key that shares its addresses with another leaves that`
        + `\nother key working, which defeats the point of revoking it.`
    );
}

/** Signing a keys repo that still holds a revoked key would publish it back to every machine that
    took it out. Only applies to a repo that holds keys and has a revoke repo to check - signing
    anything else is none of this function's business. */
async function refuseRevokedKeys(repoPath: string) {
    if (!await pathExists(path.join(repoPath, "authorized_keys"))) {
        return;
    }
    // Read for its value, so stdout has to be on its own. runPromise joins it with stderr.
    let origin = await spawnPromise({ command: "git", args: ["remote", "get-url", "origin"], cwd: repoPath });
    let originURL = origin.stdout.trim();
    if (origin.status !== 0 || !originURL) {
        return;
    }
    let revoked;
    try {
        revoked = await revokedKeysInRepo({ repoPath, sourceURL: originURL });
    } catch (e) {
        // No revoke repo, or no access to it. Nothing has been revoked that we can see.
        return;
    }
    if (!revoked.length) {
        return;
    }
    throw new Error(
        `Expected ${repoPath} to hold no revoked keys, it holds ${revoked.length}:\n`
        + revoked.map(entry => `  ${entry.revocation.fingerprint} revoked by ${entry.revocation.revokedBy || "?"}`
            + ` after use from ${entry.revocation.attempt?.ip || "?"}`).join("\n")
        + `\nDelete them from authorized_keys, or run "yarn unrevoke" here to allow them again.`
    );
}

/** Writes the manifest and its signature into a repo. Separate from the command so anything that
    changes a keys repo can leave it signed, rather than telling someone to go and do it. */
export async function signRepo(config: { repoPath: string; keyPath?: string }) {
    let { repoPath } = config;
    let signingKey = config.keyPath && expandHome(config.keyPath) || await ensureDefaultKey();
    if (!await pathExists(signingKey)) {
        throw new Error(`Expected a signing key at ${signingKey}, no such file exists`);
    }

    await refuseUnusableKeys(repoPath);
    await refuseRevokedKeys(repoPath);

    let manifest = await buildManifest(repoPath);
    console.log(`${MANIFEST_NAME} covers ${manifest.files.length} file(s) in ${repoPath}`);

    // The manifest is built and signed away from the repo, and only moved in once both exist.
    // Landing a new manifest next to an old signature produces a pair that can never verify, and
    // the daemon reading it can only treat that as tampering.
    let stagingDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "signfiles-"));
    let stagedManifest = path.join(stagingDirectory, MANIFEST_NAME);
    let stagedSignature = `${stagedManifest}.sig`;
    await fs.writeFile(stagedManifest, formatManifest(manifest));

    // Signing happens before any git work, so a failed push never costs a second touch of the key.
    await runPromise(`ssh-keygen -Y sign -f ${quote(signingKey)} -n ${SIGN_NAMESPACE} ${quote(stagedManifest)}`);
    // Checked with the same code the daemon verifies with, over the same normalised bytes, so what
    // is about to be committed is proven to pass the check every other machine will run on it.
    verifySSHSIG({
        signature: await fs.readFile(stagedSignature, "utf8"),
        message: normalizeContent(await fs.readFile(stagedManifest)),
        namespace: SIGN_NAMESPACE,
    });
    await fs.copyFile(stagedManifest, path.join(repoPath, MANIFEST_NAME));
    await fs.copyFile(stagedSignature, path.join(repoPath, SIGNATURE_NAME));
    await fs.rm(stagingDirectory, { recursive: true, force: true });
    console.log(`Signed with ${await publicKeyOf(signingKey)}`);
}
