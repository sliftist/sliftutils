import fs from "fs/promises";
import { DEFAULT_WEBHOOK_FILE_PATH, formatWebhookFile } from "./discord";
import { findRepoSecret, saveRepoSecret } from "../authorizedKeys/localKeysRepo";
import { readRemoteFile, THIS_MACHINE, writeRemoteFile } from "../helpers/remoteSSH";

const WEBHOOK_SECRET_NAME = "discord-webhook";

/** The webhook file this machine should read: its own, or the one saved in the keys repo when it has none. */
export async function findWebhookFile() {
    if (await fs.access(DEFAULT_WEBHOOK_FILE_PATH).then(() => true, () => false)) return DEFAULT_WEBHOOK_FILE_PATH;
    return await findRepoSecret(WEBHOOK_SECRET_NAME) || DEFAULT_WEBHOOK_FILE_PATH;
}

/** Gives this machine the webhook saved in the keys repo, if it has none of its own. */
export async function restoreWebhook() {
    let saved = await findRepoSecret(WEBHOOK_SECRET_NAME);
    if (!saved || await readRemoteFile({ host: THIS_MACHINE, filePath: DEFAULT_WEBHOOK_FILE_PATH })) return;
    await writeRemoteFile({
        host: THIS_MACHINE,
        filePath: DEFAULT_WEBHOOK_FILE_PATH,
        contents: await fs.readFile(saved, "utf8"),
        fileMode: "600",
        directoryMode: "700",
    });
    console.log(`Restored ${DEFAULT_WEBHOOK_FILE_PATH} from ${saved}`);
}

export async function saveWebhook(webhookURL: string) {
    await saveRepoSecret({ name: WEBHOOK_SECRET_NAME, contents: formatWebhookFile(webhookURL) });
}
