import fs from "fs/promises";
import path from "path";
import { readRepoKeys } from "./authorizedKeys";
import { spawnPromise } from "../helpers/spawn";

// The keys repo as a person has it checked out, beside their other repos, and the secrets kept in it. Those are what setting a machine up takes (the Discord webhook, the source's deploy key, the signing key's files). They used to be only in the user's folder and /etc, so they were lost with the operating system. The machine still has working copies there, because the daemon starts before every disk is mounted, and because ssh refuses a private key others can read, which is every file on some file systems. A copy that is missing is restored from here.

const SIBLING_NAME = "authorized_keys";
const SECRETS_DIR = ".portsecure";
const NODE_MODULES_PART = `${path.sep}node_modules${path.sep}`;

/** A git checkout that actually holds keys. Both halves matter: a repo with no authorized_keys is some other repo, and a directory that is not a checkout has nothing to push. */
export async function isKeysRepo(repoPath: string) {
    try {
        await fs.access(path.join(repoPath, ".git"));
        await readRepoKeys(repoPath);
        return true;
    } catch (e) {
        return false;
    }
}

/** The repo the working directory is inside, or "" when it is not inside one. */
export async function repoOfCurrentDirectory() {
    // Read for its value, so stdout has to be on its own. runPromise joins it with stderr, and a git warning glued to the front of this becomes a directory that does not exist.
    let topLevel = await spawnPromise({ command: "git", args: ["rev-parse", "--show-toplevel"] });
    return topLevel.status === 0 && topLevel.stdout.trim() && path.resolve(topLevel.stdout.trim()) || "";
}

/** Where a checkout beside the others would be: next to the repo we are run in, and next to the project this code is installed in, which is the same place unless the working directory is somewhere unrelated. */
export function siblingRepoPaths(currentRepo: string) {
    let ownRoot = path.resolve(__dirname, "..", "..");
    let project = ownRoot.split(NODE_MODULES_PART)[0];
    let paths = [currentRepo || process.cwd(), project].map(repoPath => path.join(path.dirname(repoPath), SIBLING_NAME));
    return [...new Set(paths)];
}

/** The keys repo a person has checked out here, or "" when there is none. */
async function localKeysRepo() {
    let current = await repoOfCurrentDirectory();
    for (let repoPath of [current, ...siblingRepoPaths(current)]) {
        if (repoPath && await isKeysRepo(repoPath)) {
            return repoPath;
        }
    }
    return "";
}

/** Where a secret is in the local keys repo, or "" when it is not there. */
export async function findRepoSecret(name: string) {
    let repoPath = await localKeysRepo();
    if (!repoPath) return "";
    let filePath = path.join(repoPath, SECRETS_DIR, name);
    let stats = await fs.stat(filePath).catch(() => undefined);
    return stats?.isFile() && filePath || "";
}

/** Keeps a secret in the local keys repo, ignored by git. Without such a repo nothing is written, and the machine's own copy is the only one. */
export async function saveRepoSecret(config: { name: string; contents: string }) {
    let { name, contents } = config;
    let repoPath = await localKeysRepo();
    if (!repoPath) return;
    let directory = path.join(repoPath, SECRETS_DIR);
    let filePath = path.join(directory, name);
    if (await fs.readFile(filePath, "utf8").catch(() => "") === contents) return;

    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    // Ignores everything in the folder, itself included, so it holds without the repo's own .gitignore naming it.
    await fs.writeFile(path.join(directory, ".gitignore"), "*\n");
    // signfiles and the rest run "git add -A" and push, so nothing is written unless git confirms it will leave the file alone.
    let ignored = await spawnPromise({ command: "git", args: ["check-ignore", "-q", `${SECRETS_DIR}/${name}`], cwd: repoPath });
    if (ignored.status !== 0) {
        throw new Error(`Expected git to ignore ${filePath}, so the secret in it is never committed. git check-ignore exited ${ignored.status}. ${ignored.stderr.trim()}`);
    }
    await fs.writeFile(filePath, contents, { mode: 0o600 });
    console.log(`Saved to ${filePath}, which git ignores`);
}

export async function removeRepoSecret(name: string) {
    let filePath = await findRepoSecret(name);
    if (!filePath) return;
    await fs.rm(filePath);
    console.log(`Removed ${filePath}`);
}

/** Puts a saved secret back where this machine uses it. Returns whether there was one to restore. */
export async function restoreRepoSecret(config: { name: string; filePath: string }) {
    let { name, filePath } = config;
    let saved = await findRepoSecret(name);
    if (!saved) return false;
    await fs.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
    await fs.writeFile(filePath, await fs.readFile(saved, "utf8"), { mode: 0o600 });
    console.log(`Restored ${filePath} from ${saved}`);
    return true;
}
