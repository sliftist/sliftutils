import path from "path";
import { bundle } from "./bundler";
import fs from "fs";

function normalizePath(value: string): string {
    return value.replace(/\\/g, "/");
}

function reachableModules(config: { entryPath: string; loaded: NodeJS.Module[] }): NodeJS.Module[] {
    let byPath = new Map(config.loaded.map(x => [normalizePath(x.filename), x]));
    let reached = new Set<NodeJS.Module>();
    let pending = [normalizePath(config.entryPath)];
    while (pending.length > 0) {
        let next = byPath.get(pending.pop() || "");
        if (!next || reached.has(next)) continue;
        reached.add(next);
        let requires = (next as NodeJS.Module & { requires?: Record<string, string> }).requires || {};
        for (let resolved of Object.values(requires)) {
            pending.push(normalizePath(resolved));
        }
    }
    if (reached.size === 0) {
        throw new Error(`Expected the entry ${config.entryPath} to be among the ${config.loaded.length} loaded modules, but it was not, so there is nothing to bundle`);
    }
    return config.loaded.filter(x => reached.has(x));
}

async function main() {
    // NOTE: Using yargs added ~0.5s to the time to run this, and considering we run in ~1s... that's just too much 
    let entryPoint = process.argv[2];
    let outputFolder = process.argv[3];
    if (!entryPoint) {
        throw new Error("No entry point provided. Please use the --entryPoint option.");
    }
    if (!outputFolder) {
        throw new Error("No output folder provided. Please use the --outputFolder option.");
    }
    // We prefer production, as this is what the bundler uses internally. This ensures that in the build and when run, we will have the same environment, which will result in the same requires being called.
    process.env.NODE_ENV = process.env.NODE_ENV || "production";
    require(entryPoint);

    let name = path.basename(entryPoint);
    if (name.endsWith(".ts") || name.endsWith(".tsx")) {
        name = name.split(".").slice(0, -1).join(".");
    }

    let loaded = Object.values(require.cache).filter((x): x is NodeJS.Module => !!x && x.id !== module.id);
    let modules = reachableModules({ entryPath: require.resolve(entryPoint), loaded });
    let left = loaded.filter(x => !modules.includes(x)).map(x => normalizePath(x.filename));
    console.log(`Bundling ${modules.length} modules reachable from ${entryPoint}; left out ${left.length} loaded only by the build itself${left.some(x => x.includes("/typescript/")) && " (the TypeScript compiler among them)" || ""}`);

    let bundled = await bundle({
        modules,
        rootPath: path.resolve("."),
        entryPoints: [entryPoint],
    });

    // Two artifacts: `name.js` without the sourcemap (the sourcemap is usually bigger than the code itself, so this is what production serves) and `name.debug.js` with the inline sourcemap appended (serve it behind something like a ?debug query param).
    async function write(finalPath: string, contents: string) {
        let tempPath = `${finalPath}.tmp`;
        try {
            await fs.promises.writeFile(tempPath, contents);
            await fs.promises.rename(tempPath, finalPath);
        } finally {
            try {
                await fs.promises.unlink(tempPath);
            } catch { }
        }
    }
    await write(`${outputFolder}/${name}.js`, bundled.bundle);
    await write(`${outputFolder}/${name}.debug.js`, bundled.bundle + "\n" + bundled.sourceMapComment);
}
main().catch(err => { console.error(err); process.exitCode = 1; }).finally(() => process.exit());
