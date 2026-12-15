export interface ParsedIceServer {
    urls: string | string[];
    username?: string;
    credential?: string;
}
export declare function parseRtcIceServer(value: unknown): ParsedIceServer | undefined;
export declare function parseRtcIceServers(values: unknown): ParsedIceServer[];
//# sourceMappingURL=ice-servers.d.ts.map