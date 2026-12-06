import type { HttpErrorStatus } from "../../../infrastructure/http";
export type Artifact = {
	id: string;
	name: string;
	mime: "image/png" | "image/svg+xml" | "text/csv" | "application/json";
	bytes: number;
};
export type Result = {
	value: unknown;
	stdout: string;
	stderr: string;
	stdoutTruncated: boolean;
	stderrTruncated: boolean;
	artifacts: Artifact[];
};
export type JobState =
	| "submitting"
	| "queued"
	| "running"
	| "collecting"
	| "completed"
	| "failed"
	| "cancelled"
	| "indeterminate"
	| "deleted";
export type JobView = {
	id: string;
	state: JobState;
	stage: string | null;
	code: string;
	cancelRequested: boolean;
	progress: { message: string; ratio?: number } | null;
	result: Result | null;
	error: { code: string; message?: string } | null;
	artifactError: string | null;
	artifacts: Array<Artifact & { ready: boolean }>;
	expiresAt: string | null;
	createdAt: number;
	updatedAt: number;
	revision: number;
};
export const errorStatus = {
	compute_not_found: 404,
	compute_artifact_not_found: 404,
	invalid_request: 400,
} as const satisfies Record<string, HttpErrorStatus>;
