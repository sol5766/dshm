import { z } from 'zod';
export declare const WORKSPACE_GIT_CAPABILITY: "workspace.git.read.v1";
export declare const WORKSPACE_GIT_TURN_CAPABILITY: "workspace.git.turn.v1";
export declare const WORKSPACE_GIT_METHODS: readonly ["workspace.git.status", "workspace.git.diff", "workspace.git.turns"];
export declare const WORKSPACE_GIT_SCOPES: readonly ["all", "staged", "unstaged"];
export type WorkspaceGitScope = typeof WORKSPACE_GIT_SCOPES[number];
export declare const WORKSPACE_GIT_TURN_OUTCOMES: readonly ["completed", "stopped", "failed"];
export type WorkspaceGitTurnOutcome = typeof WORKSPACE_GIT_TURN_OUTCOMES[number];
export declare const WORKSPACE_GIT_FILE_STATUSES: readonly ["modified", "added", "deleted", "renamed", "copied", "untracked", "unmerged"];
export type WorkspaceGitFileStatus = typeof WORKSPACE_GIT_FILE_STATUSES[number];
export declare const WORKSPACE_GIT_MAX_FILES = 200;
export declare const WORKSPACE_GIT_MAX_TURNS = 32;
export declare const WORKSPACE_GIT_MAX_STATUS_STDOUT_BYTES: number;
export declare const WORKSPACE_GIT_MAX_DIFF_BYTES: number;
export declare const WORKSPACE_GIT_MAX_DIFF_LINES = 2500;
export declare const WORKSPACE_GIT_DEFAULT_CONTEXT_LINES = 3;
export declare const WORKSPACE_GIT_MAX_CONTEXT_LINES = 20;
export declare const WORKSPACE_GIT_TIMEOUT_MS = 10000;
export declare const WORKSPACE_GIT_MAX_CONCURRENT = 4;
export declare const WORKSPACE_GIT_MAX_PATH_LENGTH = 1024;
/**
 * Lexical validation for a workspace-relative POSIX path passed to read-only Git RPCs.
 * Rejects control characters, drive/ADS colons, backslashes, leading dashes (flag injection),
 * absolute paths, and `.` / `..` / empty segments.
 */
export declare function isSafeWorkspaceGitRelativePath(value: string): boolean;
export declare const workspaceGitScopeSchema: z.ZodEnum<{
    all: "all";
    staged: "staged";
    unstaged: "unstaged";
}>;
export declare const workspaceGitTurnOutcomeSchema: z.ZodEnum<{
    completed: "completed";
    stopped: "stopped";
    failed: "failed";
}>;
export declare const workspaceGitFileStatusSchema: z.ZodEnum<{
    modified: "modified";
    added: "added";
    deleted: "deleted";
    renamed: "renamed";
    copied: "copied";
    untracked: "untracked";
    unmerged: "unmerged";
}>;
export declare const workspaceGitStatusParamsSchema: z.ZodObject<{
    sessionId: z.ZodString;
    scope: z.ZodOptional<z.ZodEnum<{
        all: "all";
        staged: "staged";
        unstaged: "unstaged";
    }>>;
    turnId: z.ZodOptional<z.ZodString>;
}, z.core.$strict>;
export type WorkspaceGitStatusParams = z.infer<typeof workspaceGitStatusParamsSchema>;
export declare const workspaceGitFileEntrySchema: z.ZodObject<{
    path: z.ZodString;
    oldPath: z.ZodOptional<z.ZodString>;
    status: z.ZodEnum<{
        modified: "modified";
        added: "added";
        deleted: "deleted";
        renamed: "renamed";
        copied: "copied";
        untracked: "untracked";
        unmerged: "unmerged";
    }>;
    staged: z.ZodBoolean;
    unstaged: z.ZodBoolean;
    additions: z.ZodNullable<z.ZodNumber>;
    deletions: z.ZodNullable<z.ZodNumber>;
    isBinary: z.ZodBoolean;
}, z.core.$strict>;
export type WorkspaceGitFileEntry = z.infer<typeof workspaceGitFileEntrySchema>;
export declare const workspaceGitStatusResultSchema: z.ZodObject<{
    isGitRepo: z.ZodBoolean;
    branch: z.ZodOptional<z.ZodString>;
    headShortSha: z.ZodOptional<z.ZodString>;
    hasHead: z.ZodBoolean;
    scope: z.ZodEnum<{
        all: "all";
        staged: "staged";
        unstaged: "unstaged";
    }>;
    turnId: z.ZodOptional<z.ZodString>;
    files: z.ZodArray<z.ZodObject<{
        path: z.ZodString;
        oldPath: z.ZodOptional<z.ZodString>;
        status: z.ZodEnum<{
            modified: "modified";
            added: "added";
            deleted: "deleted";
            renamed: "renamed";
            copied: "copied";
            untracked: "untracked";
            unmerged: "unmerged";
        }>;
        staged: z.ZodBoolean;
        unstaged: z.ZodBoolean;
        additions: z.ZodNullable<z.ZodNumber>;
        deletions: z.ZodNullable<z.ZodNumber>;
        isBinary: z.ZodBoolean;
    }, z.core.$strict>>;
    totalFiles: z.ZodNumber;
    truncated: z.ZodBoolean;
    totalAdditions: z.ZodNumber;
    totalDeletions: z.ZodNumber;
}, z.core.$strict>;
export type WorkspaceGitStatusResult = z.infer<typeof workspaceGitStatusResultSchema>;
export declare const workspaceGitDiffParamsSchema: z.ZodObject<{
    sessionId: z.ZodString;
    path: z.ZodOptional<z.ZodString>;
    scope: z.ZodOptional<z.ZodEnum<{
        all: "all";
        staged: "staged";
        unstaged: "unstaged";
    }>>;
    contextLines: z.ZodOptional<z.ZodNumber>;
    turnId: z.ZodOptional<z.ZodString>;
}, z.core.$strict>;
export type WorkspaceGitDiffParams = z.infer<typeof workspaceGitDiffParamsSchema>;
export declare const workspaceGitDiffResultSchema: z.ZodObject<{
    isGitRepo: z.ZodBoolean;
    path: z.ZodOptional<z.ZodString>;
    scope: z.ZodEnum<{
        all: "all";
        staged: "staged";
        unstaged: "unstaged";
    }>;
    turnId: z.ZodOptional<z.ZodString>;
    diff: z.ZodString;
    bytes: z.ZodNumber;
    lines: z.ZodNumber;
    additions: z.ZodNumber;
    deletions: z.ZodNumber;
    isBinary: z.ZodBoolean;
    truncated: z.ZodBoolean;
    truncatedReason: z.ZodOptional<z.ZodEnum<{
        "max-bytes": "max-bytes";
        "max-lines": "max-lines";
    }>>;
}, z.core.$strict>;
export type WorkspaceGitDiffResult = z.infer<typeof workspaceGitDiffResultSchema>;
export declare const workspaceGitTurnsParamsSchema: z.ZodObject<{
    sessionId: z.ZodString;
}, z.core.$strict>;
export type WorkspaceGitTurnsParams = z.infer<typeof workspaceGitTurnsParamsSchema>;
export declare const workspaceGitTurnSummarySchema: z.ZodObject<{
    turnId: z.ZodString;
    nativeTurnId: z.ZodOptional<z.ZodString>;
    turnIndex: z.ZodNumber;
    startedAt: z.ZodNumber;
    endedAt: z.ZodNumber;
    outcome: z.ZodEnum<{
        completed: "completed";
        stopped: "stopped";
        failed: "failed";
    }>;
    files: z.ZodArray<z.ZodObject<{
        path: z.ZodString;
        oldPath: z.ZodOptional<z.ZodString>;
        status: z.ZodEnum<{
            modified: "modified";
            added: "added";
            deleted: "deleted";
            renamed: "renamed";
            copied: "copied";
            untracked: "untracked";
            unmerged: "unmerged";
        }>;
        staged: z.ZodBoolean;
        unstaged: z.ZodBoolean;
        additions: z.ZodNullable<z.ZodNumber>;
        deletions: z.ZodNullable<z.ZodNumber>;
        isBinary: z.ZodBoolean;
    }, z.core.$strict>>;
    totalFiles: z.ZodNumber;
    truncated: z.ZodBoolean;
    totalAdditions: z.ZodNumber;
    totalDeletions: z.ZodNumber;
}, z.core.$strict>;
export type WorkspaceGitTurnSummary = z.infer<typeof workspaceGitTurnSummarySchema>;
export declare const workspaceGitTurnsResultSchema: z.ZodObject<{
    isGitRepo: z.ZodBoolean;
    branch: z.ZodOptional<z.ZodString>;
    headShortSha: z.ZodOptional<z.ZodString>;
    turns: z.ZodArray<z.ZodObject<{
        turnId: z.ZodString;
        nativeTurnId: z.ZodOptional<z.ZodString>;
        turnIndex: z.ZodNumber;
        startedAt: z.ZodNumber;
        endedAt: z.ZodNumber;
        outcome: z.ZodEnum<{
            completed: "completed";
            stopped: "stopped";
            failed: "failed";
        }>;
        files: z.ZodArray<z.ZodObject<{
            path: z.ZodString;
            oldPath: z.ZodOptional<z.ZodString>;
            status: z.ZodEnum<{
                modified: "modified";
                added: "added";
                deleted: "deleted";
                renamed: "renamed";
                copied: "copied";
                untracked: "untracked";
                unmerged: "unmerged";
            }>;
            staged: z.ZodBoolean;
            unstaged: z.ZodBoolean;
            additions: z.ZodNullable<z.ZodNumber>;
            deletions: z.ZodNullable<z.ZodNumber>;
            isBinary: z.ZodBoolean;
        }, z.core.$strict>>;
        totalFiles: z.ZodNumber;
        truncated: z.ZodBoolean;
        totalAdditions: z.ZodNumber;
        totalDeletions: z.ZodNumber;
    }, z.core.$strict>>;
}, z.core.$strict>;
export type WorkspaceGitTurnsResult = z.infer<typeof workspaceGitTurnsResultSchema>;
//# sourceMappingURL=workspace-git.d.ts.map