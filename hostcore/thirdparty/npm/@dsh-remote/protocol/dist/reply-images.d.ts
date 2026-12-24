type Block = Record<string, unknown>;
/** ACP messages have a single block, tools may wrap each block in ToolCallContent. */
export declare function acpContentBlocks(content: unknown): Block[];
/** Some adapters mirror tool content into rawOutput. Do not duplicate those images. */
export declare function acpReplyImages(update: Block): Block[];
export declare function codexToolImageSources(item: Block): Block[][];
/** Plain Host paths only. Never let remote results select a device-local URI. */
export declare function codexImagePath(item: Block): string | undefined;
export {};
//# sourceMappingURL=reply-images.d.ts.map