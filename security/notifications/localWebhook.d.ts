/** The webhook file this machine should read: its own, or the one saved in the keys repo when it has none. */
export declare function findWebhookFile(): Promise<string>;
/** Gives this machine the webhook saved in the keys repo, if it has none of its own. */
export declare function restoreWebhook(): Promise<void>;
export declare function saveWebhook(webhookURL: string): Promise<void>;
