import { z } from 'zod';
export declare const DSH_WEB_CAPABILITY = "dsh.web.v1";
export declare const DSH_WEB_SERVICE_CAPABILITY = "dsh.web.service.v1";
export declare const dshWebServicePortsSchema: z.ZodObject<{
    ports: z.ZodArray<z.ZodNumber>;
}, z.core.$strict>;
export declare const dshWebGrantSchema: z.ZodObject<{
    url: z.ZodURL;
    browserGrant: z.ZodString;
    expiresAt: z.ZodNumber;
}, z.core.$strict>;
export type DshWebGrant = z.infer<typeof dshWebGrantSchema>;
export declare const DSH_WEB_LAN_CAPABILITY = "dsh.web.lan.direct.v1";
export declare const DSH_WEB_LAN_IPV6_CAPABILITY = "dsh.web.lan.ipv6.v1";
export declare const sameLinkIpv6PairSchema: z.ZodObject<{
    hostAddress: z.ZodIPv6;
    hostPort: z.ZodNumber;
    peerAddress: z.ZodIPv6;
    peerPort: z.ZodNumber;
}, z.core.$strict>;
export type SameLinkIpv6Pair = z.infer<typeof sameLinkIpv6PairSchema>;
export declare function isDshWebLanAddress(address: string): boolean;
export declare const dshWebLanOpenSchema: z.ZodObject<{
    sameLinkIpv6Pair: z.ZodOptional<z.ZodObject<{
        hostAddress: z.ZodIPv6;
        hostPort: z.ZodNumber;
        peerAddress: z.ZodIPv6;
        peerPort: z.ZodNumber;
    }, z.core.$strict>>;
}, z.core.$strict>;
export declare const dshWebLanSessionSchema: z.ZodObject<{
    sessionId: z.ZodUUID;
}, z.core.$strict>;
export declare const dshWebLanGrantSchema: z.ZodObject<{
    browserGrant: z.ZodString;
    expiresAt: z.ZodNumber;
    sessionId: z.ZodUUID;
    url: z.ZodURL;
}, z.core.$strict>;
//# sourceMappingURL=dsh-web.d.ts.map