import { z } from 'zod';
import type { CodexAppFrameData } from './index.js';
export declare const MAX_IMAGE_FRAME_LENGTH: number;
export declare const MAX_IMAGE_FRAME_PARTS = 256;
export declare const imageFragmentSchema: z.ZodObject<{
    id: z.ZodString;
    index: z.ZodNumber;
    count: z.ZodNumber;
    method: z.ZodEnum<{
        "session/update": "session/update";
        "item/started": "item/started";
        "item/completed": "item/completed";
        "turn/completed": "turn/completed";
    }>;
}, z.core.$strict>;
export type ImageFragment = z.infer<typeof imageFragmentSchema>;
/** One ordered assembly per subscription. Never dispatch partial JSON to a reducer. */
export declare function imageFrameReceiver(domain: 'codex' | 'acp'): <T extends CodexAppFrameData>(data: T) => T | undefined;
//# sourceMappingURL=image-frame.d.ts.map