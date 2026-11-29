import type { CollectionResource } from "@eumenes/artifact-ui";
import {
	keepPreviousData,
	useQueries,
	useQueryClient,
} from "@tanstack/react-query";
import { useCallback, useMemo, useRef, useState } from "react";
import type { ArtifactDefinitionV1 } from "../../../../api/domains/capabilities/contracts";
import type { EumenesClient } from "../../../../client";
import { queryRoots } from "../../queryKeys";
import {
	collectionResource,
	defaultPaging,
	getPath,
	pagingParams,
	rowsOf,
	type FormOptions,
	type PagingQuery,
} from "./collections";

/** How often a list is re-read while one of its rows is in a state the registration watches. */
const REFRESH_MS = 3000;
/** Consecutive read errors after which the watched polling stops. */
const MAX_FAILURES = 3;

export const collectionQueryKey = (
	identity: string,
	artifactRevisionId: string,
) =>
	[
		queryRoots.toolchainArtifacts,
		identity,
		"collection",
		artifactRevisionId,
	] as const;

/**
 * The registered collections of an artifact: each source is read (with the table query as
 * `params` when it pages), and its resource is built from the registration and the data.
 * Paging, sorting and search are further reads of the same source.
 */
const EMPTY_DIRTY_DOCUMENTS: ReadonlySet<string> = new Set();

export function useCollections(
	client: EumenesClient,
	artifact: ArtifactDefinitionV1,
	artifactRevisionId: string,
	dirtyDocuments: ReadonlySet<string> = EMPTY_DIRTY_DOCUMENTS,
) {
	const cache = useQueryClient();
	// Consecutive failed reads per source: the watched polling stops after a few of them.
	const failures = useRef(new Map<string, number>());
	const collections = useMemo(
		() => artifact.collections ?? [],
		[artifact.collections],
	);
	const [queries, setQueries] = useState<Record<string, PagingQuery>>({});
	const [messages, setMessages] = useState<Record<string, string>>({});
	const queryOf = useCallback(
		(source: string) => queries[source] ?? defaultPaging,
		[queries],
	);
	const reads = useQueries({
		queries: collections.map((collection) => ({
			queryKey: [
				...collectionQueryKey(client.identity, artifactRevisionId),
				collection.source,
				collection.paging ? queryOf(collection.source) : null,
			],
			queryFn: async ({ signal }: { signal: AbortSignal }) => {
				try {
					const read = await client.toolchainArtifactSource(
						artifactRevisionId,
						collection.source,
						undefined,
						signal,
						collection.paging
							? pagingParams(queryOf(collection.source))
							: undefined,
					);
					failures.current.delete(collection.source);
					return read.data;
				} catch (error) {
					failures.current.set(
						collection.source,
						(failures.current.get(collection.source) ?? 0) + 1,
					);
					throw error;
				}
			},
			retry: false,
			placeholderData: keepPreviousData,
			// Only while a row is in a registered state (a running test): no other polling.
			refetchInterval: (query: { state: { data: unknown } }) => {
				const watch = collection.refreshWhile;
				// A source that keeps failing is not hammered: a manual refresh starts it again.
				if ((failures.current.get(collection.source) ?? 0) >= MAX_FAILURES)
					return false;
				return watch &&
					rowsOf(collection, query.state.data).some((row) =>
						watch.in.includes(getPath(row, watch.key) as never),
					)
					? REFRESH_MS
					: false;
			},
		})),
	});
	// Choices of form fields that name an `optionsSource`: the source of this artifact whose
	// binding query matches, read for its `data.options`.
	const optionQueries = useMemo(
		() =>
			[
				...new Set(
					collections.flatMap((c) =>
						[
							...(c.create?.fields ?? []),
							...c.rowActions.flatMap((a) => a.form?.fields ?? []),
						].flatMap((f) => (f.optionsSource ? [f.optionsSource] : [])),
					),
				),
			].flatMap((query) => {
				const source = artifact.sourceBindings.find((s) => s.query === query);
				return source ? [{ query, source: source.source }] : [];
			}),
		[collections, artifact.sourceBindings],
	);
	const optionReads = useQueries({
		queries: optionQueries.map(({ source }) => ({
			queryKey: [
				queryRoots.toolchainArtifacts,
				client.identity,
				"form-options",
				artifactRevisionId,
				source,
			],
			queryFn: async ({ signal }: { signal: AbortSignal }) =>
				(
					await client.toolchainArtifactSource(
						artifactRevisionId,
						source,
						undefined,
						signal,
					)
				).data,
			retry: false,
		})),
	});
	const optionReadsSig = optionReads
		.map((r) => `${r.dataUpdatedAt}:${r.isFetching ? 1 : 0}`)
		.join("|");
	const formOptions = useMemo(() => {
		const map: Map<string, Array<{ value: string; label: string }>> = new Map();
		optionQueries.forEach(({ query }, index) => {
			const options = (
				optionReads[index]?.data as { options?: unknown } | undefined
			)?.options;
			if (Array.isArray(options))
				map.set(
					query,
					options.flatMap((o) =>
						o &&
						typeof o === "object" &&
						typeof (o as { value: unknown }).value === "string" &&
						typeof (o as { label: unknown }).label === "string"
							? [o as { value: string; label: string }]
							: [],
					),
				);
		});
		return map;
		// eslint-disable-next-line react-hooks/exhaustive-deps -- optionReads array identity changes every render; optionReadsSig tracks data updates
	}, [optionQueries, optionReadsSig]);
	const readsSig = reads
		.map(
			(r) =>
				`${r.dataUpdatedAt}:${r.isFetching ? 1 : 0}:${r.isError ? 1 : 0}:${r.data === undefined ? 0 : 1}`,
		)
		.join("|");
	const { resources, data } = useMemo(() => {
		const nextResources: Record<string, CollectionResource> = {};
		const nextData: Record<string, unknown> = {};
		collections.forEach((collection, index) => {
			const read = reads[index]!;
			nextData[collection.source] = read.data;
			nextResources[collection.source] = collectionResource({
				collection,
				data: read.data,
				bindings: artifact.actionBindings,
				// A new read always has a later time; stale events are refused by this number.
				revision: read.dataUpdatedAt,
				query: queryOf(collection.source),
				busy: read.isFetching,
				error: read.isError
					? "一覧を読み込めません。画面を更新して再試行してください。"
					: undefined,
				message: messages[collection.source],
				formOptions,
				dirtyDocuments,
			});
		});
		return { resources: nextResources, data: nextData };
		// eslint-disable-next-line react-hooks/exhaustive-deps -- reads array identity changes every render; readsSig tracks query state transitions
	}, [
		collections,
		readsSig,
		artifact.actionBindings,
		queryOf,
		messages,
		formOptions,
		dirtyDocuments,
	]);
	const reload = useCallback(() => {
		failures.current.clear();
		return cache.invalidateQueries({
			queryKey: collectionQueryKey(client.identity, artifactRevisionId),
		});
	}, [cache, client.identity, artifactRevisionId]);
	const isDirty = useCallback(
		(document: string) => dirtyDocuments.has(document),
		[dirtyDocuments],
	);
	const page = useCallback(
		(source: string, query: PagingQuery) =>
			setQueries((old) => ({ ...old, [source]: query })),
		[],
	);
	const say = useCallback(
		(source: string, message: string) =>
			setMessages((old) => ({ ...old, [source]: message })),
		[],
	);
	return {
		collections,
		formOptions: formOptions as FormOptions,
		resources,
		data,
		reload,
		/** The shared draft of this document has unapplied changes. */
		isDirty,
		page,
		say,
	};
}
export type Collections = ReturnType<typeof useCollections>;
