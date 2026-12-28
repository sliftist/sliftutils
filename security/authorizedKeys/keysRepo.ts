import fs from "fs/promises";
import os from "os";
import { CONFIG_PATH } from "./daemon/paths";
import { isKeysRepo, repoOfCurrentDirectory, siblingRepoPaths } from "./localKeysRepo";
import { sourceRepoPath } from "./sources";
import { expandHome } from "../helpers/paths";
import { spawnPromise } from "../helpers/spawn";

// The one place that answers "which keys repo". Everything that reads or writes one comes here:
// signing, unrevoking, machine trust, and adding a machine. They were each working it out their
// own way, which is how signfiles ended up signing whatever repo you happened to be standing in.

/** The checkout the daemon keeps up to date, on a machine that has the daemon. */
async function configuredRepo() {
    if (os.platform() === "win32") {
        return "";
    }
    let config = await fs.readFile(CONFIG_PATH, "utf8").catch(() => "");
    let sourceURL = config && (JSON.parse(config).repoSources || [])[0] || "";
    return sourceURL && sourceRepoPath(sourceURL) || "";
}

async function originOf(repoPath: string) {
    let origin = await spawnPromise({ command: "git", args: ["remote", "get-url", "origin"], cwd: repoPath });
    let url = origin.stdout.trim();
    if (origin.status !== 0 || !url) {
        throw new Error(`Expected ${repoPath} to have an origin remote, it has none`);
    }
    return url;
}

/** The keys repo to act on.

    A named one if there is one, otherwise the repo the command is being run in if that repo holds
    keys, otherwise the one the daemon here keeps, otherwise the one checked out beside the other
    repos. Running in some other repo therefore reaches the keys repo
    rather than acting on whatever happened to be around - signing sliftutils because that is where
    the terminal was is never what anybody meant. */
export async function resolveKeysRepo(named?: string): Promise<{ repoPath: string; sourceURL: string }> {
    let tried: string[] = [];

    let candidates: string[] = [];
    if (named) {
        candidates.push(expandHome(named));
    } else {
        let current = await repoOfCurrentDirectory();
        if (current) {
            candidates.push(current);
        }
        let configured = await configuredRepo();
        if (configured) {
            candidates.push(configured);
        }
        candidates.push(...siblingRepoPaths(current));
        candidates = [...new Set(candidates)];
    }

    for (let repoPath of candidates) {
        if (await isKeysRepo(repoPath)) {
            return { repoPath, sourceURL: await originOf(repoPath) };
        }
        tried.push(repoPath);
    }

    let clonePath = !named && candidates[candidates.length - 1];
    throw new Error(
        `Expected a git repo holding authorized_keys, found none.\n`
        + `Looked in:\n  ${tried.join("\n  ")}`
        + (clonePath && `\nClone it beside your other repos:\n  git clone <your authorized_keys repo> ${clonePath}` || "")
    );
}
