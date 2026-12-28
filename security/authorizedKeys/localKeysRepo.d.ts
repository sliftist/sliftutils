/** A git checkout that actually holds keys. Both halves matter: a repo with no authorized_keys is some other repo, and a directory that is not a checkout has nothing to push. */
export declare function isKeysRepo(repoPath: string): Promise<boolean>;
/** The repo the working directory is inside, or "" when it is not inside one. */
export declare function repoOfCurrentDirectory(): Promise<string>;
/** Where a checkout beside the others would be: next to the repo we are run in, and next to the project this code is installed in, which is the same place unless the working directory is somewhere unrelated. */
export declare function siblingRepoPaths(currentRepo: string): string[];
/** Where a secret is in the local keys repo, or "" when it is not there. */
export declare function findRepoSecret(name: string): Promise<string>;
/** Keeps a secret in the local keys repo, ignored by git. Without such a repo nothing is written, and the machine's own copy is the only one. */
export declare function saveRepoSecret(config: {
    name: string;
    contents: string;
}): Promise<void>;
export declare function removeRepoSecret(name: string): Promise<void>;
/** Puts a saved secret back where this machine uses it. Returns whether there was one to restore. */
export declare function restoreRepoSecret(config: {
    name: string;
    filePath: string;
}): Promise<boolean>;
